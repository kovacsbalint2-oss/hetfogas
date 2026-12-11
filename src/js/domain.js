/* Tiszta üzleti logika: nem olvas globális állapotot, nem nyúl a DOM-hoz, nem hív szolgáltatást.
   Minden függvény a paramétereiből számol, ezért böngésző nélkül is tesztelhető. */

const Domain = (() => {
  // ---------- szöveg és számok ----------

  function cleanText(value, maxLength) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    return String(value).replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
  }

  function normalizeName(name) {
    return String(name).toLowerCase().replace(/\s+/g, " ").trim();
  }

  /* Betűkre és számokra bontott alak, szóközökkel határolva: teljes szavas kereséshez. */
  function wordsOf(text) {
    return " " + normalizeName(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
  }

  function numberInRange(value, min, max) {
    if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= min && number <= max ? number : null;
  }

  /* Szám generált adatból: a "15 perc" vagy "1,5" alakú szöveg elejéről is kiolvassa az értéket. */
  function looseNumber(value, min, max) {
    const strict = numberInRange(value, min, max);
    if (strict !== null || typeof value !== "string") return strict;
    const match = value.replace(",", ".").match(/-?\d+(\.\d+)?/);
    return match ? numberInRange(Number(match[0]), min, max) : null;
  }

  function isIndex(value) {
    return Number.isInteger(value) && value >= 0;
  }

  function splitList(text) {
    return String(text || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function firstArrayIn(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object") return Object.values(value).find(Array.isArray) || [];
    return [];
  }

  // ---------- bemenet-ellenőrzés (generált, mentett és megosztott adat) ----------

  function parseIngredient(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = cleanText(raw.name ?? raw.n, LIMITS.nameLength);
    if (!name) return null;
    // Hiányzó vagy értelmezhetetlen mennyiségnél ("ízlés szerint") a hozzávaló a listán marad, 1 egységgel.
    const quantity = looseNumber(raw.quantity ?? raw.q, 0.01, LIMITS.ingredientQuantity) ?? 1;
    const unit = cleanText(raw.unit ?? raw.u, 12).toLowerCase() || "db";
    return { name, quantity, unit };
  }

  function parseNutrition(raw) {
    if (!raw || typeof raw !== "object") return null;
    const kcal = looseNumber(raw.kcal, 1, LIMITS.kcal);
    const grams = (value) => looseNumber(value, 0, LIMITS.nutrientGrams);
    const protein = grams(raw.protein ?? raw.p);
    const carbs = grams(raw.carbs ?? raw.c);
    const fat = grams(raw.fat ?? raw.f);
    const fibre = grams(raw.fibre ?? raw.r);
    if ([kcal, protein, carbs, fat, fibre].includes(null)) return null;
    return {
      kcal: Math.round(kcal),
      protein: Math.round(protein),
      carbs: Math.round(carbs),
      fat: Math.round(fat),
      fibre: Math.round(fibre),
    };
  }

  function parseSteps(raw) {
    const steps = firstArrayIn(raw)
      .map((step) => cleanText(step, LIMITS.textLength))
      .filter(Boolean)
      .slice(0, LIMITS.steps);
    return steps.length ? steps : null;
  }

  function parseGuide(raw) {
    const guide = firstArrayIn(raw)
      .filter((step) => step && typeof step === "object")
      .map((step) => ({
        task: cleanText(step.task ?? step.t, LIMITS.textLength),
        how: cleanText(step.how, LIMITS.textLength),
        minutes: Math.round(numberInRange(step.minutes ?? step.min, 0, LIMITS.mealMinutes) || 0),
        doneWhen: cleanText(step.doneWhen ?? step.done, LIMITS.textLength),
        kidNote: cleanText(step.kidNote ?? step.kid, LIMITS.textLength),
      }))
      .filter((step) => step.task)
      .slice(0, LIMITS.steps);
    return guide.length ? guide : null;
  }

  /* Egy étel ellenőrzött alakja, vagy null, ha használhatatlan.
     A régi, rövid mezőneveket (min, cat, ing, nut, fb) is elfogadja, hogy a korábban mentett hetek betölthetők maradjanak. */
  function parseMeal(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = cleanText(raw.name, LIMITS.nameLength);
    // Értelmezhetetlen időnél a megengedett legnagyobbat feltételezzük, hogy egy elírás ne dobja el az egész hetet.
    const minutes = looseNumber(raw.minutes ?? raw.min, 1, LIMITS.mealMinutes) ?? MAX_MINUTES;
    const ingredients = (Array.isArray(raw.ingredients ?? raw.ing) ? raw.ingredients ?? raw.ing : [])
      .map(parseIngredient)
      .filter(Boolean)
      .slice(0, LIMITS.ingredientsPerMeal);
    if (!name || !ingredients.length) return null;

    const category = raw.category ?? raw.cat;
    const feedback = raw.feedback ?? raw.fb;
    return {
      name,
      minutes: Math.round(minutes),
      category: CATEGORIES.includes(category) ? category : CATEGORY.VEGETARIAN,
      why: cleanText(raw.why, LIMITS.textLength),
      kidNote: cleanText(raw.kidNote ?? raw.kid, LIMITS.textLength),
      ingredients,
      nutrition: parseNutrition(raw.nutrition ?? raw.nut),
      steps: parseSteps(raw.steps),
      guide: parseGuide(raw.guide),
      feedback: Object.values(FEEDBACK).includes(feedback) ? feedback : null,
    };
  }

  function parseWeek(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.days) || raw.days.length !== DAYS_IN_WEEK) return null;
    const days = raw.days.map((day) => {
      if (!day || typeof day !== "object") return null;
      const breakfast = parseMeal(day.breakfast ?? day.b);
      const dinner = parseMeal(day.dinner ?? day.d);
      return breakfast && dinner ? { breakfast, dinner } : null;
    });
    if (days.includes(null)) return null;
    const createdAt = numberInRange(raw.createdAt ?? raw.at, 0, Number.MAX_SAFE_INTEGER) || 0;
    return {
      // A hét azonosítója a keletkezésekor rögzül, és csere vagy visszajelzés nem változtat rajta.
      id: cleanText(raw.id, 40) || (createdAt ? String(createdAt) : SAMPLE_WEEK_ID),
      sample: raw.sample === true,
      createdAt,
      days,
    };
  }

  function parseSettings(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const text = (key) => (typeof source[key] === "string" ? cleanText(source[key], LIMITS.textLength) : DEFAULT_SETTINGS[key]);
    const adults = numberInRange(source.adults, 1, LIMITS.adults);
    const budget = numberInRange(source.budget, 0, LIMITS.budget);
    return {
      adults: adults === null ? DEFAULT_SETTINGS.adults : Math.round(adults),
      kids: text("kids"),
      ban: text("ban"),
      tools: text("tools"),
      pantry: text("pantry"),
      budget: budget === null ? DEFAULT_SETTINGS.budget : Math.round(budget),
    };
  }

  function parsePriceMap(raw) {
    const map = {};
    if (!raw || typeof raw !== "object") return map;
    for (const [key, entry] of Object.entries(raw).slice(0, LIMITS.pricedItems)) {
      if (!entry || typeof entry !== "object") continue;
      const id = numberInRange(entry.id, 1, Number.MAX_SAFE_INTEGER);
      const price = numberInRange(entry.price, 0.01, LIMITS.budget);
      const packs = numberInRange(entry.packs, 1, MAX_PACKS);
      const fraction = numberInRange(entry.fraction ?? entry.frac, MIN_PACK_FRACTION, MAX_PACKS);
      if (id === null || price === null || packs === null || fraction === null) continue;
      map[key] = {
        id,
        name: cleanText(entry.name, LIMITS.nameLength),
        amount: cleanText(entry.amount ?? entry.amt, 40),
        price,
        packs: Math.round(packs),
        fraction,
      };
    }
    return map;
  }

  function parsePrices(raw) {
    if (!raw || typeof raw !== "object") return null;
    const map = parsePriceMap(raw.map);
    if (!Object.keys(map).length) return null;
    return {
      fetchedAt: numberInRange(raw.fetchedAt ?? raw.at, 0, Number.MAX_SAFE_INTEGER) || 0,
      signature: typeof (raw.signature ?? raw.sig) === "string" ? (raw.signature ?? raw.sig).slice(0, LIMITS.signatureLength) : "",
      map,
    };
  }

  function parseNameList(raw) {
    // A legutóbbi bejegyzések maradnak meg, hogy a lista ne nőhessen korlátlanul.
    return Array.isArray(raw) ? [...new Set(raw.map((name) => cleanText(name, LIMITS.nameLength)).filter(Boolean))].slice(-LIMITS.storedNames) : [];
  }

  function parseCheckedItems(raw) {
    const checked = {};
    if (raw && typeof raw === "object") {
      for (const [key, value] of Object.entries(raw).slice(0, LIMITS.checkedItems)) if (value === true) checked[key.slice(0, LIMITS.nameLength + 16)] = true;
    }
    return checked;
  }

  function defaultState() {
    return {
      version: STATE_VERSION,
      updatedAt: 0,
      settings: { ...DEFAULT_SETTINGS },
      week: parseWeek(SAMPLE_WEEK_DATA),
      rejectedNames: [],
      likedNames: [],
      checkedItems: {},
      prices: null,
    };
  }

  /* A teljes mentett állapot ellenőrzött alakja, vagy null. Bármilyen forrásból (böngésző, megosztott tár) ezen megy át. */
  function parseState(raw) {
    if (!raw || typeof raw !== "object") return null;
    const week = parseWeek(raw.week);
    if (!week) return null;
    return {
      version: STATE_VERSION,
      updatedAt: numberInRange(raw.updatedAt, 0, Number.MAX_SAFE_INTEGER) || 0,
      settings: parseSettings(raw.settings),
      week,
      rejectedNames: parseNameList(raw.rejectedNames ?? raw.banned),
      likedNames: parseNameList(raw.likedNames ?? raw.liked),
      checkedItems: parseCheckedItems(raw.checkedItems ?? raw.done),
      prices: parsePrices(raw.prices ?? raw.kifli),
    };
  }

  /* Sérült hetet tartalmazó böngészős mentés mentése: a beállítások és a visszajelzések megmaradnak, a hét a mintahét lesz.
     Megosztott állapotra nem használjuk, mert ott egy sérült mentés nem írhatja felül a család hetét. */
  function recoverState(raw) {
    if (!raw || typeof raw !== "object") return null;
    return {
      ...defaultState(),
      settings: parseSettings(raw.settings),
      rejectedNames: parseNameList(raw.rejectedNames ?? raw.banned),
      likedNames: parseNameList(raw.likedNames ?? raw.liked),
    };
  }

  // ---------- hét és szabályok ----------

  function allMeals(week) {
    return week.days.flatMap((day) => SLOTS.map((slot) => day[slot]));
  }

  function countDinners(week, category) {
    return week.days.filter((day) => day.dinner.category === category).length;
  }

  function weekRules(week) {
    const fish = countDinners(week, CATEGORY.FISH);
    const legume = countDinners(week, CATEGORY.LEGUME);
    const redMeat = countDinners(week, CATEGORY.RED_MEAT);
    const processed = countDinners(week, CATEGORY.PROCESSED);
    const slowMeals = allMeals(week).filter((meal) => meal.minutes > MAX_MINUTES).length;
    return [
      { id: "fish", label: `Hal: ${fish} (legalább ${WEEK_RULES.minFishDinners})`, ok: fish >= WEEK_RULES.minFishDinners },
      { id: "legume", label: `Hüvelyes: ${legume} (legalább ${WEEK_RULES.minLegumeDinners})`, ok: legume >= WEEK_RULES.minLegumeDinners },
      { id: "redMeat", label: `Vörös hús: ${redMeat} (legfeljebb ${WEEK_RULES.maxRedMeatDinners})`, ok: redMeat <= WEEK_RULES.maxRedMeatDinners },
      { id: "processed", label: `Feldolgozott hús: ${processed} (legfeljebb ${WEEK_RULES.maxProcessedDinners})`, ok: processed <= WEEK_RULES.maxProcessedDinners },
      {
        id: "minutes",
        label: slowMeals ? `${slowMeals} étel ${MAX_MINUTES} perc felett` : `Mind ${MAX_MINUTES} percen belül`,
        ok: slowMeals === 0,
      },
    ];
  }

  /* Minden, ami miatt egy generált hét nem felel meg: megszegett szabály, visszautasított étel, ismétlődés. */
  function weekViolations(week, rejectedNames) {
    const violations = weekRules(week)
      .filter((rule) => !rule.ok)
      .map((rule) => rule.label);
    const rejected = new Set(rejectedNames.map(normalizeName));
    const seen = new Set();
    for (const meal of allMeals(week)) {
      const key = normalizeName(meal.name);
      if (rejected.has(key)) violations.push(`Korábban nem vált be: ${meal.name}`);
      if (seen.has(key)) violations.push(`Kétszer szerepel: ${meal.name}`);
      seen.add(key);
    }
    return violations;
  }

  /* Miért nem fogadható el egy csereétel: null, ha rendben van. */
  function swapProblem(meal, otherMealNames, rejectedNames) {
    const key = normalizeName(meal.name);
    if (meal.minutes > MAX_MINUTES) return `${meal.minutes} perces, a határ ${MAX_MINUTES} perc`;
    if (rejectedNames.map(normalizeName).includes(key)) return `korábban nem vált be: ${meal.name}`;
    if (otherMealNames.map(normalizeName).includes(key)) return `már szerepel a héten: ${meal.name}`;
    return null;
  }

  function shoppingItems(state) {
    return aggregateShopping(state.week, splitList(state.settings.pantry));
  }

  function todayIndex(date) {
    return (date.getDay() + 6) % DAYS_IN_WEEK;
  }

  function householdSize(settings) {
    return Math.max(1, settings.adults + splitList(settings.kids).length);
  }

  // ---------- bevásárlás ----------

  function ingredientKey(ingredient) {
    return normalizeName(ingredient.name) + "|" + ingredient.unit;
  }

  /* Csak teljes névre vagy teljes szóra illeszkedik: a "bors" nem szűri ki a "zöldborsó"-t. */
  function isPantryItem(name, pantryItems) {
    const words = wordsOf(name);
    return pantryItems.some((item) => {
      const needle = wordsOf(item).trim();
      return needle !== "" && words.includes(" " + needle + " ");
    });
  }

  /* A hét összevont bevásárlólistája az alapkészlet és a visszautasított ételek nélkül. */
  function aggregateShopping(week, pantryItems) {
    const byKey = new Map();
    for (const meal of allMeals(week)) {
      if (meal.feedback === FEEDBACK.REJECTED) continue;
      for (const ingredient of meal.ingredients) {
        if (isPantryItem(ingredient.name, pantryItems)) continue;
        const key = ingredientKey(ingredient);
        const existing = byKey.get(key);
        if (existing) existing.quantity += ingredient.quantity;
        else byKey.set(key, { key, name: ingredient.name, quantity: ingredient.quantity, unit: ingredient.unit });
      }
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, "hu"));
  }

  function shoppingSignature(items) {
    return items.map((item) => `${item.key}=${item.quantity}`).join(";");
  }

  function arePricesStale(prices, items) {
    return Boolean(prices) && prices.signature !== shoppingSignature(items);
  }

  // ---------- árak ----------

  /* Egy recept ára a felhasznált mennyiség arányában.
     Egy hozzávaló heti költsége = fraction (hány csomagnyi kell a hétre) × csomagár; ebből a recept a saját mennyiségének arányát kapja. */
  function mealCost(meal, items, priceMap) {
    const weeklyQuantity = new Map(items.map((item) => [item.key, item.quantity]));
    let sum = 0;
    let missing = 0;
    let priced = 0;
    for (const ingredient of meal.ingredients) {
      const key = ingredientKey(ingredient);
      const total = weeklyQuantity.get(key);
      if (!total) continue; // alapkészlet, vagy az étel nincs a listán
      const product = priceMap[key];
      if (!product) {
        missing += 1;
        continue;
      }
      priced += 1;
      sum += (ingredient.quantity / total) * product.fraction * product.price;
    }
    return priced ? { sum, missing } : null;
  }

  /* A kosár végösszege egész csomagokkal. */
  function cartTotal(items, priceMap) {
    let total = 0;
    let missing = 0;
    for (const item of items) {
      const product = priceMap[item.key];
      if (product) total += product.packs * product.price;
      else missing += 1;
    }
    return { total, missing };
  }

  function cartItems(items, priceMap) {
    return items
      .filter((item) => priceMap[item.key])
      .map((item) => ({ productId: priceMap[item.key].id, quantity: priceMap[item.key].packs }));
  }

  // ---------- Kifli-válaszok ----------

  function searchKeyword(ingredientName) {
    return ingredientName.replace(/\s*\(.*?\)/g, "").trim();
  }

  /* A keresés találatai hozzávalónként. A válasz alakját nem feltételezzük: ami nem illik, abból nem lesz jelölt. */
  function parseSearchPayload(payload, requestedItems) {
    let body = payload;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        body = null;
      }
    }
    const results = body && Array.isArray(body.results) ? body.results : [];
    return requestedItems.map((item, index) => {
      const products = results[index] && Array.isArray(results[index].products) ? results[index].products : [];
      const candidates = products
        .filter((product) => product && product.inStock !== false)
        .map((product) => ({
          id: numberInRange(product.productId, 1, Number.MAX_SAFE_INTEGER),
          name: cleanText(product.productName, LIMITS.nameLength),
          amount: cleanText(product.textualAmount, 40),
          price: numberInRange(product.price, 0.01, LIMITS.budget),
        }))
        .filter((candidate) => candidate.id !== null && candidate.price !== null);
      return { ...item, candidates };
    });
  }

  /* A termékválasztás eredménye: csak olyan termék fogadható el, amelyet a Kifli tényleg visszaadott. */
  function parseProductChoices(raw, itemsWithCandidates) {
    const priceMap = {};
    for (const choice of firstArrayIn(raw)) {
      if (!choice || typeof choice !== "object") continue;
      const item = isIndex(choice.index) ? itemsWithCandidates[choice.index] : null;
      if (!item) continue;
      const product = item.candidates.find((candidate) => candidate.id === Number(choice.productId));
      if (!product) continue;
      const packs = Math.min(MAX_PACKS, Math.max(1, Math.round(Number(choice.packs) || 1)));
      const fraction = Math.min(packs, Math.max(MIN_PACK_FRACTION, Number(choice.fraction) || packs));
      priceMap[item.key] = { id: product.id, name: product.name, amount: product.amount, price: product.price, packs, fraction };
    }
    return priceMap;
  }

  function isKifliUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && (parsed.hostname === KIFLI_HOST || parsed.hostname.endsWith("." + KIFLI_HOST));
    } catch {
      return false;
    }
  }

  /* A kosárlink a válaszból: az első https cím, amely a Kifli saját címére mutat. */
  function extractCheckoutUrl(payload) {
    const text = typeof payload === "string" ? payload : JSON.stringify(payload ?? "");
    const urls = text.match(/https:\/\/[^\s"'\\]+/g) || [];
    return urls.find(isKifliUrl) || "";
  }

  // ---------- megjelenítési formátumok ----------

  function formatFt(amount) {
    return Math.round(amount).toLocaleString("hu-HU") + " Ft";
  }

  function formatQuantity(quantity, unit) {
    return Math.round(quantity * 10) / 10 + " " + unit;
  }

  return {
    aggregateShopping,
    allMeals,
    arePricesStale,
    cartItems,
    cartTotal,
    defaultState,
    extractCheckoutUrl,
    firstArrayIn,
    formatFt,
    formatQuantity,
    householdSize,
    ingredientKey,
    isIndex,
    isKifliUrl,
    isPantryItem,
    mealCost,
    normalizeName,
    parseGuide,
    parseMeal,
    parseNutrition,
    parseProductChoices,
    parseSearchPayload,
    parseSettings,
    parseState,
    parseSteps,
    parseWeek,
    recoverState,
    searchKeyword,
    shoppingItems,
    shoppingSignature,
    splitList,
    swapProblem,
    todayIndex,
    weekRules,
    weekViolations,
  };
})();
