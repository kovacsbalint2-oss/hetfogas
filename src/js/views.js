/* Nézetek: az állapotból rajzolják ki a felületet. Állapotot nem módosítanak, a műveleteket az Actions végzi. */

/* A felület átmeneti, nem mentett állapota. */
const Ui = {
  view: "week",
  generating: false,
  pricing: false,
  nutritionLoading: false,
  nutritionFailed: false,
  nutritionAttempted: "",
  confirmRefill: false,
  filledWeekId: null,
  weekStatus: "",
  kifliStatus: { text: "", link: "" },
};

const Views = (() => {
  const SETTINGS_FIELDS = { adults: "s-adults", kids: "s-kids", ban: "s-ban", tools: "s-tools", pantry: "s-pantry", budget: "s-budget" };
  const VIEW_SECTIONS = { week: "v-week", list: "v-list", set: "v-set" };
  const WEEK_ONLY = ["hero", "rules", "wbar"];

  /* Az aktuális állapotból egyszer kiszámolt, több nézet által használt értékek. */
  function derive(state) {
    const items = Domain.shoppingItems(state);
    const priceMap = state.prices ? state.prices.map : null;
    return {
      items,
      priceMap,
      pricesStale: Domain.arePricesStale(state.prices, items),
      household: Domain.householdSize(state.settings),
    };
  }

  // ---------- ételkártya részei ----------

  function nutritionRow(meal) {
    if (!meal.nutrition) {
      return Ui.nutritionLoading
        ? h("p", { class: "tag none" }, "Tápérték számítása…")
        : h("p", { class: "tag none" }, h("button", { class: "btn small quiet", type: "button", onclick: () => Actions.ensureNutrition({ manual: true }) }, "Tápérték kiszámítása"));
    }
    const cells = [
      ["kalória", meal.nutrition.kcal + " kcal"],
      ["fehérje", meal.nutrition.protein + " g"],
      ["szénhidrát", meal.nutrition.carbs + " g"],
      ["zsír", meal.nutrition.fat + " g"],
      ["rost", meal.nutrition.fibre + " g"],
    ];
    return h("dl", { class: "nut" }, cells.map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, value))));
  }

  function priceTag(meal, derived) {
    if (!FEATURES.kifli) return null;
    if (!derived.priceMap) return h("p", { class: "tag none" }, "Az ár még nincs lekérve a Kifliről");
    if (derived.pricesStale) return h("p", { class: "tag stale" }, "Az ár elavult, kérd le újra");
    const cost = Domain.mealCost(meal, derived.items, derived.priceMap);
    if (!cost) return h("p", { class: "tag none" }, "Ehhez nincs Kifli-találat");
    return h(
      "p",
      { class: "tag" },
      (cost.missing ? "legalább " : "kb. ") + Domain.formatFt(cost.sum),
      h("small", {}, Domain.formatFt(cost.sum / derived.household) + " fejenként")
    );
  }

  function mealCard(meal, dayIndex, slot, derived) {
    const focusKey = (action) => `${dayIndex}-${slot}-${action}`;
    const named = (label) => `${label}: ${meal.name}`;
    const stateClass = meal.feedback === FEEDBACK.REJECTED ? " no" : meal.feedback === FEEDBACK.LIKED ? " okd" : "";
    const button = (label, action, onclick, extra = {}) =>
      h("button", { class: "btn small", type: "button", "data-focus-key": focusKey(action), "aria-label": named(label), onclick, ...extra }, label);

    return h(
      "article",
      { class: "meal" + stateClass },
      plateArt(meal.category),
      h("div", {}, h("div", { class: "head" }, h("span", {}, SLOT_LABEL[slot]), h("span", { class: "min" }, meal.minutes + " perc")), h("h3", {}, meal.name)),
      h("p", { class: "why" }, meal.why),
      nutritionRow(meal),
      priceTag(meal, derived),
      h(
        "div",
        { class: "foot" },
        button("Elkészítés", "cook", () => openCooking(dayIndex, slot), { class: "btn small primary" }),
        button("Hozzávalók", "ingredients", () => openIngredients(dayIndex, slot)),
        button("Másikat kérek", "swap", () => Actions.swapMeal(dayIndex, slot), { class: "btn small quiet", disabled: Ui.generating })
      ),
      h(
        "div",
        { class: "fbk" },
        button("Bevált", "liked", () => Actions.setFeedback(dayIndex, slot, FEEDBACK.LIKED), { "aria-pressed": meal.feedback === FEEDBACK.LIKED }),
        button("Nem vált be", "rejected", () => Actions.setFeedback(dayIndex, slot, FEEDBACK.REJECTED), { "aria-pressed": meal.feedback === FEEDBACK.REJECTED })
      )
    );
  }

  // ---------- heti nézet ----------

  function renderHero(state, derived) {
    const dayIndex = Domain.todayIndex(new Date());
    const dinner = state.week.days[dayIndex].dinner;
    if (dinner.feedback === FEEDBACK.REJECTED) {
      byId("hero").replaceChildren();
      return;
    }
    byId("hero").replaceChildren(
      h(
        "section",
        { class: "hero" },
        h("div", { class: "when" }, `Ma este, ${DAY_NAMES[dayIndex].toLowerCase()}, ${dinner.minutes} perc alatt`),
        h("h2", {}, dinner.name),
        h("p", { class: "why" }, dinner.why),
        h(
          "div",
          { class: "foot" },
          h("button", { class: "btn", type: "button", "data-focus-key": "hero-cook", onclick: () => openCooking(dayIndex, "dinner") }, "Elkészítés"),
          priceTag(dinner, derived)
        ),
        plateArt(dinner.category)
      )
    );
  }

  function renderWeek(state, derived) {
    byId("sub").textContent = state.week.sample ? "Mintahét. Készíts sajátot a beállításaitok alapján." : "A beállításaitok alapján készült.";
    byId("rules").replaceChildren(...Domain.weekRules(state.week).map((rule) => h("li", { class: rule.ok ? "ok" : "bad" }, rule.label)));
    byId("v-week").replaceChildren(
      ...state.week.days.map((day, dayIndex) =>
        h("section", { class: "day" }, h("h2", {}, DAY_NAMES[dayIndex]), h("div", { class: "tray" }, SLOTS.map((slot) => mealCard(day[slot], dayIndex, slot, derived))))
      )
    );
    byId("gen").disabled = Ui.generating;
  }

  // ---------- bevásárlás ----------

  function shoppingRow(item, index, state, derived) {
    const product = derived.priceMap ? derived.priceMap[item.key] : null;
    const id = "shop-item-" + index;
    const checkbox = h("input", { type: "checkbox", id, "data-focus-key": "shop-" + item.key, onchange: (event) => Actions.setItemChecked(item.key, event.target.checked) });
    checkbox.checked = state.checkedItems[item.key] === true;
    const productLine = product
      ? h("span", { class: "prod" }, product.name + (product.amount ? ", " + product.amount : ""))
      : derived.priceMap
        ? h("span", { class: "prod" }, "Nincs megfelelő találat a Kiflin")
        : null;
    const needed = Domain.formatQuantity(item.quantity, item.unit);
    return h(
      "li",
      {},
      checkbox,
      h("label", { for: id }, item.name, productLine),
      h("span", { class: "q" }, product ? h("b", {}, Domain.formatFt(product.packs * product.price)) : null, product ? `${product.packs} csomag, kell: ${needed}` : needed)
    );
  }

  function cartButtonLabel(state, derived) {
    if (derived.pricesStale) return "Előbb frissítsd az árakat";
    if (!Actions.previousCartFill(state.week)) return "Kosárba teszem a Kiflin";
    return Ui.confirmRefill ? "Mégis hozzáadom újra" : "Újra a kosárba teszem";
  }

  function renderShopping(state, derived) {
    const rows = derived.items.map((item, index) => shoppingRow(item, index, state, derived));
    byId("shop").replaceChildren(...(rows.length ? rows : [h("li", {}, "Nincs tétel a listán.")]));

    byId("list-note").textContent = FEATURES.kifli
      ? "Az alapkészlet tételei (Beállítások) nem szerepelnek a listán. A termékeket a Kifli kínálatából Claude választja ki; a kosárban bármelyiket kicserélheted. Időpontot választani és fizetni a Kifli felületén kell."
      : "Az alapkészlet tételei (Beállítások) nem szerepelnek a listán. A listát kimásolhatod, és beillesztheted a boltod keresőjébe vagy egy jegyzetbe.";
    byId("kifli-bar").hidden = !FEATURES.kifli;
    if (!FEATURES.kifli) {
      byId("sum").hidden = true;
      return;
    }

    const hasPrices = Boolean(derived.priceMap);
    byId("sum").hidden = !hasPrices;
    byId("cart").hidden = !hasPrices;
    byId("price").disabled = byId("price2").disabled = Ui.pricing;
    byId("price").textContent = hasPrices ? "Árak frissítése" : "Árak lekérése a Kifliről";
    byId("price2").textContent = hasPrices ? "Árak frissítése a Kifliről" : "Mennyibe kerül? Árak a Kifliről";
    if (!hasPrices) return;

    const { total, missing } = Domain.cartTotal(derived.items, derived.priceMap);
    const budget = state.settings.budget;
    byId("sum").className = "sum" + (budget && total > budget ? " over" : "");
    byId("sumval").textContent = Domain.formatFt(total);
    byId("sumlabel").textContent =
      "Kosár összesen" +
      (budget ? ` (keret: ${Domain.formatFt(budget)})` : "") +
      (missing ? `, ${missing} tétel nélkül` : "") +
      `. Árak: ${formatDateTime(state.prices.fetchedAt)}` +
      (derived.pricesStale ? ". A hét azóta változott, kérd le újra." : ".");
    byId("cart").textContent = cartButtonLabel(state, derived);
    byId("cart").disabled = Ui.pricing || derived.pricesStale;
  }

  // ---------- állapotsorok ----------

  function renderStatus() {
    const kifliText = Ui.kifliStatus.text;
    const weekText = Ui.weekStatus || kifliText;
    byId("status").hidden = !weekText || Ui.view !== "week";
    byId("status").textContent = weekText;

    const kifliLine = byId("kstatus");
    kifliLine.hidden = !kifliText;
    kifliLine.replaceChildren(kifliText);
    if (Domain.isKifliUrl(Ui.kifliStatus.link)) {
      kifliLine.append(" ", h("a", { href: Ui.kifliStatus.link, target: "_blank", rel: "noopener noreferrer" }, "Kosár megnyitása a Kiflin"));
    }
  }

  function renderSync() {
    const status = Store.syncStatus();
    const text = status.failed
      ? "A megosztás most nem működik: a változások csak ezen az eszközön vannak meg."
      : status.replacedByRemote
        ? "A családi állapot közben másik eszközön megváltozott, ezért azt töltöttem be. Az itt végzett utolsó módosítás nem került mentésre."
        : "";
    byId("sync").hidden = !text;
    byId("sync").textContent = text;
  }

  function renderFeedbackSummary(state) {
    const liked = state.likedNames.length ? `Bevált ételek: ${state.likedNames.join(", ")}. ` : "";
    const rejected = state.rejectedNames.length ? `Nem jön vissza: ${state.rejectedNames.join(", ")}.` : "";
    byId("liked").textContent = liked + rejected;
  }

  function renderAll() {
    const state = Store.get();
    const derived = derive(state);
    keepFocus(() => {
      renderHero(state, derived);
      renderWeek(state, derived);
      renderShopping(state, derived);
    });
    renderFeedbackSummary(state);
    renderStatus();
    renderSync();
  }

  // ---------- nézetváltás és beállítások ----------

  function showView(view) {
    Ui.view = view;
    for (const button of document.querySelectorAll(".tabs button")) {
      if (button.dataset.view === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    for (const [name, sectionId] of Object.entries(VIEW_SECTIONS)) byId(sectionId).hidden = name !== view;
    document.querySelector(".top").hidden = view !== "week";
    for (const id of WEEK_ONLY) byId(id).hidden = view !== "week";
    if (!FEATURES.kifli) byId("wbar").hidden = true;
    if (view === "set") fillSettingsForm();
    renderStatus();
    window.scrollTo(0, 0);
  }

  /* A mentett beállítások betöltése az űrlapba. Csak a fül megnyitásakor és távoli frissítéskor fut,
     hogy a félig beírt, még nem mentett szöveget ne írja felül egy újrarajzolás. */
  function fillSettingsForm() {
    const settings = Store.get().settings;
    for (const [key, id] of Object.entries(SETTINGS_FIELDS)) {
      const field = byId(id);
      if (document.activeElement !== field) field.value = settings[key]; // amibe éppen ír, azt nem írjuk felül
    }
  }

  function readSettingsForm() {
    const values = {};
    for (const [key, id] of Object.entries(SETTINGS_FIELDS)) values[key] = byId(id).value;
    values.adults = Number(values.adults);
    values.budget = values.budget === "" ? null : Number(values.budget);
    return values;
  }

  // ---------- lapok: hozzávalók és elkészítés ----------

  function closeSheet() {
    byId("dlg").close();
  }

  function openIngredients(dayIndex, slot) {
    const meal = Store.get().week.days[dayIndex][slot];
    let stepsFailed = false;

    const draw = () => {
      const state = Store.get();
      const derived = derive(state);
      const household = `${state.settings.adults} felnőtt és ${Domain.splitList(state.settings.kids).length} gyerek részére`;
      const stepsBlock = meal.steps
        ? h("ol", {}, meal.steps.map((step) => h("li", {}, step)))
        : h("p", { class: "muted" }, stepsFailed ? "A lépéseket most nem sikerült betölteni. Zárd be, és nyisd meg újra." : "A lépések betöltése folyamatban…");
      byId("sheet").replaceChildren(
        plateArt(meal.category),
        h("h2", { id: "d-name" }, meal.name),
        h("p", { class: "sheet-sub" }, `${meal.minutes} perc, ${household}`),
        priceTag(meal, derived),
        meal.nutrition ? h("h3", {}, "Tápérték egy felnőtt adagra (becsült)") : null,
        meal.nutrition ? nutritionRow(meal) : null,
        h("h3", {}, "Hozzávalók"),
        h("ul", {}, meal.ingredients.map((ingredient) => h("li", {}, `${ingredient.name}, ${Domain.formatQuantity(ingredient.quantity, ingredient.unit)}`))),
        h("h3", {}, "Elkészítés"),
        stepsBlock,
        meal.kidNote ? h("p", { class: "kid" }, "Gyerekeknek: " + meal.kidNote) : null,
        h("div", { class: "sheet-actions" }, h("button", { class: "btn", type: "button", "data-focus-key": "sheet-close", onclick: closeSheet }, "Bezárás"))
      );
    };

    draw();
    byId("dlg").showModal();
    if (!meal.steps) {
      Actions.loadSteps(meal)
        .catch(() => {
          stepsFailed = true;
        })
        .finally(() => {
          if (byId("dlg").open) keepFocus(draw);
        });
    }
  }

  function openCooking(dayIndex, slot) {
    const meal = Store.get().week.days[dayIndex][slot];
    let stepIndex = 0;
    let note = "";

    const stepList = () => meal.guide || (meal.steps || []).map((task) => ({ task }));

    const draw = () => {
      const steps = stepList();
      stepIndex = Math.min(stepIndex, Math.max(0, steps.length - 1));
      const step = steps[stepIndex];
      const isLast = stepIndex >= steps.length - 1;
      const go = (delta) => () => {
        stepIndex += delta;
        keepFocus(draw);
      };
      byId("sheet").replaceChildren(
        h(
          "div",
          { class: "cook" },
          h("h2", { id: "d-name" }, meal.name),
          h(
            "div",
            { "aria-live": "polite" },
            step ? h("div", { class: "n" }, `${stepIndex + 1}. lépés a(z) ${steps.length} közül`) : null,
            step ? h("p", { class: "big" }, step.task) : h("p", { class: "muted" }, "Az elkészítés leírása készül…"),
            step && step.how ? h("p", { class: "how" }, step.how) : null,
            step && step.minutes ? h("p", { class: "meta" }, `Idő: kb. ${step.minutes} perc`) : null,
            step && step.doneWhen ? h("p", { class: "meta" }, "Akkor jó, ha: " + step.doneWhen) : null,
            step && step.kidNote ? h("p", { class: "kid" }, "Gyerekeknek: " + step.kidNote) : null,
            note ? h("p", { class: "meta" }, note) : null
          ),
          h(
            "div",
            { class: "nav" },
            h("button", { class: "btn", type: "button", "data-focus-key": "cook-prev", disabled: stepIndex === 0, onclick: go(-1) }, "Előző"),
            isLast
              ? h("button", { class: "btn primary", type: "button", "data-focus-key": "cook-next", onclick: closeSheet }, "Kész")
              : h("button", { class: "btn primary", type: "button", "data-focus-key": "cook-next", onclick: go(1) }, "Következő")
          )
        )
      );
    };

    draw();
    byId("dlg").showModal();
    if (!meal.guide) {
      note = "A részletes magyarázat most töltődik be…";
      draw();
      Actions.loadGuide(meal)
        .then(() => {
          note = "";
          stepIndex = 0;
        })
        .catch(() => {
          note = stepList().length
            ? "A részletes magyarázatot most nem sikerült betölteni, a rövid lépések láthatók."
            : "Az elkészítés leírását most nem sikerült betölteni. Zárd be, és próbáld újra.";
        })
        .finally(() => {
          if (byId("dlg").open) keepFocus(draw);
        });
    }
  }

  return { fillSettingsForm, readSettingsForm, renderAll, renderStatus, showView };
})();
