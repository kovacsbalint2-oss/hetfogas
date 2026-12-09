/* Műveletek: minden, amit a felhasználó elindíthat. Itt találkozik az állapot, a szolgáltatások és a nézet. */

const Actions = (() => {
  const GENERATION_ATTEMPTS = 2;

  /* Egy művelet futtatása úgy, hogy közben ugyanaz nem indítható újra. A jelző minden esetben visszaáll. */
  async function runExclusive(flag, task) {
    if (Ui[flag]) return;
    Ui[flag] = true;
    Views.renderAll();
    try {
      await task();
    } finally {
      Ui[flag] = false;
      Views.renderAll();
    }
  }

  function setWeekStatus(text) {
    Ui.kifliStatus = { text: "", link: "" }; // egy korábbi Kifli-üzenet ne térjen vissza a heti nézetben
    Ui.weekStatus = text;
    Views.renderStatus();
  }

  function setKifliStatus(text, link = "") {
    Ui.weekStatus = ""; // a heti nézet egyetlen állapotsora mindig a legutóbbi művelethez tartozik
    Ui.kifliStatus = { text, link };
    Views.renderStatus();
  }

  function isCurrentMeal(meal) {
    return Domain.allMeals(Store.get().week).includes(meal);
  }

  // ---------- hét generálása és csere ----------

  /* Új hét kérése. A választ ellenőrizzük; ha szabályt sért, egyszer újrakérjük a hibák felsorolásával. */
  async function requestWeek(state) {
    let best = null;
    let lastProblems = [];
    for (let attempt = 0; attempt < GENERATION_ATTEMPTS; attempt += 1) {
      const raw = await Llm.askJson(Prompts.week(state, lastProblems));
      const days = Array.isArray(raw) ? raw : raw && raw.days;
      const week = Domain.parseWeek({ sample: false, createdAt: Date.now(), days });
      if (!week) {
        lastProblems = ["A válasz nem 7 érvényes napot tartalmazott."];
        continue;
      }
      const violations = Domain.weekViolations(week, state.rejectedNames);
      if (!best || violations.length < best.violations.length) best = { week, violations };
      if (!violations.length) break;
      lastProblems = violations;
    }
    if (!best) throw new AppError(ERROR.BAD_ANSWER);
    return best; // a legkevesebb szabályt sértő érvényes hét
  }

  function generateWeek() {
    return runExclusive("generating", async () => {
      setWeekStatus("Készül az új hét. Ez nagyjából egy percig tart.");
      try {
        const { week, violations } = await requestWeek(Store.get());
        Ui.confirmRefill = false;
        Store.update(
          (state) => {
            state.week = week;
            state.checkedItems = {};
            state.prices = null;
          },
          { replacesWeek: true }
        );
        setWeekStatus(
          violations.length ? `Az új hét elkészült, de nem teljesít minden szabályt (${violations.join("; ")}). Az érintett ételt a „Másikat kérek” gombbal cserélheted.` : ""
        );
        ensureNutrition();
      } catch (error) {
        setWeekStatus(describeError(toAppError(error, ERROR.LLM_FAILED)));
      }
    });
  }

  /* Csereétel kérése. Visszautasított, ismétlődő vagy túl hosszú ételt nem fogadunk el. */
  async function requestSwap(state, dayIndex, slot) {
    const otherNames = Domain.allMeals(state.week)
      .filter((meal) => meal !== state.week.days[dayIndex][slot])
      .map((meal) => meal.name);
    let problem = "";
    for (let attempt = 0; attempt < GENERATION_ATTEMPTS; attempt += 1) {
      const meal = Domain.parseMeal(await Llm.askJson(Prompts.swap(state, dayIndex, slot, problem)));
      problem = meal ? Domain.swapProblem(meal, otherNames, state.rejectedNames) : "a válasz nem volt érvényes étel";
      if (meal && !problem) return meal;
    }
    throw new AppError(ERROR.BAD_ANSWER);
  }

  function swapMeal(dayIndex, slot) {
    return runExclusive("generating", async () => {
      const state = Store.get();
      const week = state.week;
      setWeekStatus("Keresek helyette másikat: " + week.days[dayIndex][slot].name);
      try {
        const meal = await requestSwap(state, dayIndex, slot);
        if (Store.get().week !== week) {
          setWeekStatus(""); // közben másik hét töltődött be, a csere arra már nem érvényes
          return;
        }
        Store.update((current) => {
          current.week.days[dayIndex][slot] = meal;
          current.week.sample = false; // a hét azonosítója marad: ugyanaz a hét, egy cserével
        });
        setWeekStatus("");
        ensureNutrition();
      } catch (error) {
        setWeekStatus(describeError(toAppError(error, ERROR.LLM_FAILED)));
      }
    });
  }

  // ---------- visszajelzés és lista ----------

  function setFeedback(dayIndex, slot, value) {
    Store.update((state) => {
      const meal = state.week.days[dayIndex][slot];
      meal.feedback = meal.feedback === value ? null : value;
      const without = (names) => names.filter((name) => name !== meal.name);
      state.rejectedNames = without(state.rejectedNames);
      state.likedNames = without(state.likedNames);
      if (meal.feedback === FEEDBACK.REJECTED) state.rejectedNames.push(meal.name);
      if (meal.feedback === FEEDBACK.LIKED) state.likedNames.push(meal.name);
    });
  }

  function setItemChecked(itemKey, checked) {
    Store.update((state) => {
      if (checked) state.checkedItems[itemKey] = true;
      else delete state.checkedItems[itemKey];
    });
  }

  function saveSettings(formValues) {
    Store.update((state) => {
      state.settings = Domain.parseSettings(formValues);
    });
  }

  async function copyShoppingList() {
    const text = Domain.shoppingItems(Store.get())
      .map((item) => `${item.name}, ${Domain.formatQuantity(item.quantity, item.unit)}`)
      .join("\n");
    await navigator.clipboard.writeText(text);
  }

  // ---------- recept részletei ----------

  async function loadSteps(meal) {
    const steps = Domain.parseSteps(await Llm.askJson(Prompts.steps(meal), "quick"));
    if (!steps) throw new AppError(ERROR.BAD_ANSWER);
    if (isCurrentMeal(meal)) Store.update(() => void (meal.steps = steps));
    else meal.steps = steps;
  }

  async function loadGuide(meal) {
    const guide = Domain.parseGuide(await Llm.askJson(Prompts.guide(meal, Store.get().settings)));
    if (!guide) throw new AppError(ERROR.BAD_ANSWER);
    const apply = () => {
      meal.guide = guide;
      if (!meal.steps) meal.steps = guide.map((step) => step.task);
    };
    if (isCurrentMeal(meal)) Store.update(apply);
    else apply();
  }

  /* A hiányzó tápértékek pótlása egy kérésben.
     Magától (induláskor, új hét vagy csere után) hetente és hiányonként csak egyszer próbálkozik:
     ha nem sikerül, a kártyákon megjelenő gombbal (`manual`) indítható újra. Így nem fut kérés kérés után a háttérben. */
  async function ensureNutrition({ manual = false } = {}) {
    if (Ui.nutritionLoading) return;
    const week = Store.get().week;
    const missing = Domain.allMeals(week).filter((meal) => !meal.nutrition);
    if (!missing.length) return;
    const attemptKey = week.id + ":" + missing.map((meal) => meal.name).join("|");
    if (!manual && Ui.nutritionAttempted === attemptKey) return;
    Ui.nutritionAttempted = attemptKey;

    Ui.nutritionLoading = true;
    Ui.nutritionFailed = false;
    Views.renderAll();
    let weekChanged = false;
    try {
      const answer = Domain.firstArrayIn(await Llm.askJson(Prompts.nutrition(missing, Store.get().settings), "quick"));
      weekChanged = Store.get().week !== week;
      if (!weekChanged) {
        const filled = answer
          .map((entry) => ({ meal: entry && Domain.isIndex(entry.index) ? missing[entry.index] : null, nutrition: Domain.parseNutrition(entry) }))
          .filter((pair) => pair.meal && pair.nutrition);
        if (filled.length) Store.update(() => filled.forEach((pair) => void (pair.meal.nutrition = pair.nutrition)));
        Ui.nutritionFailed = missing.some((meal) => !meal.nutrition);
      }
    } catch {
      // Hiba esetén a kártyákon megjelenik a „Tápérték kiszámítása” gomb, onnan újraindítható.
      Ui.nutritionFailed = true;
    } finally {
      Ui.nutritionLoading = false;
      Views.renderAll();
    }
    // Ha közben lecserélődött a hét vagy egy étel, az újakra külön kérés megy (a fenti kulcs miatt legfeljebb egyszer).
    ensureNutrition();
  }

  // ---------- Kifli: árak ----------

  async function findCandidates(items) {
    const found = [];
    for (let start = 0; start < items.length; start += SEARCH_BATCH_SIZE) {
      setKifliStatus(`Termékek keresése a Kiflin: ${Math.min(start + SEARCH_BATCH_SIZE, items.length)} / ${items.length}`);
      found.push(...(await Kifli.searchProducts(items.slice(start, start + SEARCH_BATCH_SIZE))));
    }
    const withCandidates = found.filter((item) => item.candidates.length);
    if (!withCandidates.length) throw new AppError(ERROR.NO_RESULTS);
    return withCandidates;
  }

  async function chooseProducts(itemsWithCandidates) {
    const priceMap = {};
    for (let start = 0; start < itemsWithCandidates.length; start += PRODUCT_CHOICE_BATCH_SIZE) {
      setKifliStatus("A legjobb termékek kiválasztása…");
      const batch = itemsWithCandidates.slice(start, start + PRODUCT_CHOICE_BATCH_SIZE);
      Object.assign(priceMap, Domain.parseProductChoices(await Llm.askJson(Prompts.productChoice(batch)), batch));
    }
    if (!Object.keys(priceMap).length) throw new AppError(ERROR.NO_MATCH);
    return priceMap;
  }

  function checkPrices() {
    return runExclusive("pricing", async () => {
      const items = Domain.shoppingItems(Store.get());
      try {
        const priceMap = await chooseProducts(await findCandidates(items));
        Ui.confirmRefill = false;
        Store.update((state) => {
          state.prices = { fetchedAt: Date.now(), signature: Domain.shoppingSignature(items), map: priceMap };
        });
        setKifliStatus("");
      } catch (error) {
        setKifliStatus(describeError(toAppError(error, ERROR.UPSTREAM)));
      }
    });
  }

  // ---------- Kifli: kosár ----------

  /* Mikor töltöttük meg utoljára a kosarat ebből a hétből ezen az eszközön (vagy null). */
  function previousCartFill(week) {
    const marker = CartMarker.read(week);
    if (marker) return marker.at;
    return Ui.filledWeekId === week.id ? Date.now() : null;
  }

  function fillCart() {
    const state = Store.get();
    const items = Domain.shoppingItems(state);
    if (!state.prices || Domain.arePricesStale(state.prices, items)) return Promise.resolve();

    const previousFill = previousCartFill(state.week);
    if (previousFill && !Ui.confirmRefill) {
      Ui.confirmRefill = true;
      setKifliStatus(
        `Ebből a hétből már tettél tételeket a Kifli-kosaradba (${formatDateTime(previousFill)}). Ha újra hozzáadod, duplán lesznek benne. Nézd meg előbb a kosarat a Kiflin.`
      );
      Views.renderAll();
      return Promise.resolve();
    }

    const cartItems = Domain.cartItems(items, state.prices.map);
    if (!cartItems.length) return Promise.resolve();

    return runExclusive("pricing", async () => {
      setKifliStatus(`${cartItems.length} termék kerül a Kifli-kosaradba…`);
      try {
        await Kifli.addToCart(cartItems);
      } catch (error) {
        setKifliStatus(describeError(toAppError(error, ERROR.UPSTREAM), { cartWrite: true }));
        return;
      }
      CartMarker.write(state.week);
      Ui.filledWeekId = state.week.id;
      Ui.confirmRefill = false;
      // A kosárlink kényelmi extra: ha nem jön meg, a töltés attól még sikeres.
      const link = await Kifli.checkoutUrl().catch(() => "");
      setKifliStatus(`${cartItems.length} termék a Kifli-kosaradban van. Időpontot választani és fizetni a Kifli felületén tudsz.`, link);
    });
  }

  return {
    checkPrices,
    copyShoppingList,
    ensureNutrition,
    fillCart,
    generateWeek,
    loadGuide,
    loadSteps,
    previousCartFill,
    saveSettings,
    setFeedback,
    setItemChecked,
    swapMeal,
  };
})();
