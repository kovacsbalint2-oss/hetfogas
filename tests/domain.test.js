/* A tiszta üzleti logika egységtesztjei: böngésző és szolgáltatások nélkül futnak. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadDomain } = require("./helpers.js");

const { Domain, MAX_MINUTES, CATEGORY, FEEDBACK, DEFAULT_SETTINGS, MAX_PACKS } = loadDomain();
const plain = (value) => JSON.parse(JSON.stringify(value)); // a vm-ből jövő objektumok összehasonlításához

const sampleWeek = () => Domain.defaultState().week;
const meal = (overrides = {}) => ({
  name: "Teszt étel",
  minutes: 15,
  category: CATEGORY.POULTRY,
  why: "",
  kidNote: "",
  ingredients: [{ name: "csirkemell", quantity: 400, unit: "g" }],
  ...overrides,
});

test("alapkészlet: csak teljes szóra illeszkedik", () => {
  const pantry = ["só", "bors", "vaj", "olívaolaj"];
  assert.equal(Domain.isPantryItem("fagyasztott zöldborsó", pantry), false);
  assert.equal(Domain.isPantryItem("csicseriborsó konzerv", pantry), false);
  assert.equal(Domain.isPantryItem("csökkentett sótartalmú szójaszósz", pantry), false);
  assert.equal(Domain.isPantryItem("vajbab", pantry), false);
  assert.equal(Domain.isPantryItem("őrölt bors", pantry), true);
  assert.equal(Domain.isPantryItem("Vaj", pantry), true);
  assert.equal(Domain.isPantryItem("olívaolaj (extra szűz)", pantry), true);
  assert.equal(Domain.isPantryItem("só", [""]), false);
});

test("bevásárlólista: összevonás, alapkészlet és visszautasított étel nélkül", () => {
  const week = sampleWeek();
  const items = Domain.aggregateShopping(week, Domain.splitList(DEFAULT_SETTINGS.pantry));
  const byName = Object.fromEntries(items.map((item) => [item.name, item]));
  assert.equal(byName["zabpehely"].quantity, 160 + 80 + 150 + 200, "a zabpehely négy ételből adódik össze");
  assert.equal(byName["tojás"].quantity, 6 + 3 + 4 + 8);
  assert.ok(byName["fagyasztott zöldborsó"], "a zöldborsó a listán marad");
  assert.ok(!byName["olívaolaj"] && !byName["fahéj"] && !byName["méz"], "az alapkészlet nincs a listán");

  week.days[0].dinner.feedback = FEEDBACK.REJECTED;
  const withoutSalmon = Domain.aggregateShopping(week, []);
  assert.ok(!withoutSalmon.some((item) => item.name === "lazacfilé"), "a visszautasított étel hozzávalói kimaradnak");
});

test("heti szabályok: a mintahét mindet teljesíti", () => {
  const rules = Domain.weekRules(sampleWeek());
  assert.equal(rules.length, 5);
  assert.ok(rules.every((rule) => rule.ok));
  assert.deepEqual(plain(Domain.weekViolations(sampleWeek(), [])), []);
});

test("heti szabályok: a sértések névvel jelennek meg", () => {
  const week = sampleWeek();
  for (const day of week.days) {
    day.dinner.category = CATEGORY.PROCESSED;
    day.dinner.minutes = 90;
  }
  week.days[1].breakfast.name = week.days[0].breakfast.name;
  const rejected = [week.days[2].breakfast.name.toUpperCase()];
  const violations = plain(Domain.weekViolations(week, rejected));
  assert.ok(violations.some((text) => text.startsWith("Hal: 0")));
  assert.ok(violations.some((text) => text.startsWith("Feldolgozott hús: 7")));
  assert.ok(violations.some((text) => text.includes(`${MAX_MINUTES} perc felett`)));
  assert.ok(violations.some((text) => text.startsWith("Kétszer szerepel")));
  assert.ok(violations.some((text) => text.startsWith("Korábban nem vált be")), "a visszautasítás kis- és nagybetűtől független");
});

test("étel ellenőrzése: hibás adatból nem lesz étel", () => {
  assert.equal(Domain.parseMeal(null), null);
  assert.equal(Domain.parseMeal(meal({ name: undefined })), null, "név nélkül");
  assert.equal(Domain.parseMeal(meal({ name: "   " })), null);
  assert.equal(Domain.parseMeal(meal({ ingredients: [] })), null);
  assert.equal(Domain.parseMeal(meal({ ingredients: [{ quantity: 5, unit: "g" }] })), null, "név nélküli hozzávalóból nem lesz étel");
  assert.equal(Domain.parseMeal(meal({ ingredients: "nem tömb" })), null);
});

test("étel ellenőrzése: a modell pontatlan számait megengedően olvassa, irreális értéket nem enged át", () => {
  assert.equal(Domain.parseMeal(meal({ minutes: "15 perc" })).minutes, 15);
  assert.equal(Domain.parseMeal(meal({ minutes: "kb. húsz" })).minutes, MAX_MINUTES, "értelmezhetetlen idő helyett a határ");
  assert.equal(Domain.parseMeal(meal({ minutes: 100000 })).minutes, MAX_MINUTES);
  const loose = Domain.parseMeal(meal({ ingredients: [{ name: "tojás", quantity: "2 db", unit: "db" }, { name: "liszt", quantity: "1,5", unit: "kg" }, { name: "só", quantity: "ízlés szerint", unit: "" }, { name: "kolbász", quantity: -70, unit: "g" }, { name: "bors", quantity: 0 }] }));
  assert.deepEqual(plain(loose.ingredients.map((item) => [item.name, item.quantity, item.unit])), [["tojás", 2, "db"], ["liszt", 1.5, "kg"], ["só", 1, "db"], ["kolbász", 1, "g"], ["bors", 1, "db"]]);
  assert.equal(Domain.parseMeal(meal({ ingredients: [{ name: "x", quantity: 1, unit: "evőkanálnyi nagy adag" }] })).ingredients[0].unit, "evőkanálnyi");
});

test("étel ellenőrzése: normalizálás és ismeretlen értékek", () => {
  const parsed = Domain.parseMeal(meal({ category: "constructor", minutes: "12.4", nutrition: { kcal: 1e9, protein: 1, carbs: 1, fat: 1, fibre: 1 }, feedback: "talán" }));
  assert.equal(parsed.category, CATEGORY.VEGETARIAN, "ismeretlen kategória helyett alapérték");
  assert.equal(parsed.minutes, 12);
  assert.equal(parsed.nutrition, null, "irreális tápérték kimarad");
  assert.equal(parsed.feedback, null);
  assert.equal(Domain.parseMeal(meal({ minutes: 90 })).minutes, 90, "a hosszú étel érvényes adat, a szabály jelzi");
});

test("étel ellenőrzése: a régi, rövid mezőnevek is betölthetők", () => {
  const old = { name: "Régi", min: 10, cat: "hal", why: "w", kid: "k", ing: [{ n: "lazac", q: 200, u: "g" }], nut: { kcal: 300, p: 20, c: 10, f: 15, r: 2 }, fb: "ok", steps: ["a"], guide: [{ t: "tedd", how: "így", min: 2, done: "kész", kid: "" }] };
  const parsed = plain(Domain.parseMeal(old));
  assert.deepEqual(parsed.ingredients, [{ name: "lazac", quantity: 200, unit: "g" }]);
  assert.deepEqual(parsed.nutrition, { kcal: 300, protein: 20, carbs: 10, fat: 15, fibre: 2 });
  assert.equal(parsed.category, "hal");
  assert.equal(parsed.kidNote, "k");
  assert.equal(parsed.feedback, "ok");
  assert.equal(parsed.guide[0].task, "tedd");
  assert.equal(parsed.guide[0].doneWhen, "kész");
});

test("állapot ellenőrzése: sérült mentésből null, régi mentésből érvényes állapot", () => {
  assert.equal(Domain.parseState(null), null);
  assert.equal(Domain.parseState({ week: { days: [1, 2, 3, 4, 5, 6, 7] } }), null);
  assert.equal(Domain.parseState({ week: { days: [] } }), null);

  const week = sampleWeek();
  const oldShape = {
    settings: { adults: 3, pantry: null, budget: "sok" },
    week: { sample: false, at: 123, days: week.days.map((day) => ({ b: day.breakfast, d: day.dinner })) },
    banned: ["Rossz étel", "Rossz étel", 7],
    liked: "nem tömb",
    done: { "tojás|db": true, "tej|ml": "igen" },
    kifli: { at: 5, sig: "x", map: { "tojás|db": { id: 9, name: "Tojás", amt: "10 db", price: 839, packs: 3, frac: 2.1 }, rossz: { id: 1 } } },
  };
  const state = plain(Domain.parseState(oldShape));
  assert.equal(state.settings.adults, 3);
  assert.equal(state.settings.pantry, DEFAULT_SETTINGS.pantry, "hibás mező helyett alapérték");
  assert.equal(state.settings.budget, DEFAULT_SETTINGS.budget);
  assert.equal(state.week.createdAt, 123);
  assert.equal(state.week.id, "123", "a hét azonosítója a keletkezés idejéből");
  assert.deepEqual(state.rejectedNames, ["Rossz étel", "7"]);
  assert.deepEqual(state.likedNames, []);
  assert.deepEqual(state.checkedItems, { "tojás|db": true });
  assert.deepEqual(Object.keys(state.prices.map), ["tojás|db"]);
  assert.equal(state.prices.map["tojás|db"].fraction, 2.1);
});

test("állapot mentése sérült hétből: a beállítások és a visszajelzések megmaradnak", () => {
  const raw = { settings: { adults: 4, budget: 1000 }, week: { days: [1, 2] }, banned: ["Rossz"], liked: ["Jó"] };
  assert.equal(Domain.parseState(raw), null, "megosztott állapotként nem fogadható el");
  const recovered = plain(Domain.recoverState(raw));
  assert.equal(recovered.settings.adults, 4);
  assert.deepEqual(recovered.rejectedNames, ["Rossz"]);
  assert.equal(recovered.week.id, "sample");
  assert.equal(Domain.recoverState("szöveg"), null);
});

test("hét azonosítója: a mintahét \"sample\", és megmarad, ha a mentésben szerepel", () => {
  assert.equal(sampleWeek().id, "sample");
  const week = sampleWeek();
  week.sample = false;
  assert.equal(Domain.parseWeek(JSON.parse(JSON.stringify(week))).id, "sample", "csere után is ugyanaz a hét");
});

test("beállítások: a 0 Ft keret érvényes, a hibás érték alapértékre áll", () => {
  assert.equal(Domain.parseSettings({ budget: 0 }).budget, 0);
  assert.equal(Domain.parseSettings({ adults: -3 }).adults, DEFAULT_SETTINGS.adults);
  assert.equal(Domain.parseSettings({ adults: 2.6 }).adults, 3);
  assert.equal(Domain.parseSettings({ budget: null }).budget, DEFAULT_SETTINGS.budget);
  assert.equal(Domain.householdSize({ adults: 2, kids: "2, 5" }), 4);
  assert.equal(Domain.householdSize({ adults: 1, kids: "" }), 1);
});

test("árszámítás: a recept ára a felhasznált mennyiség arányában", () => {
  const dishA = Domain.parseMeal(meal({ name: "A", ingredients: [{ name: "rizs", quantity: 300, unit: "g" }, { name: "só", quantity: 1, unit: "tk" }] }));
  const dishB = Domain.parseMeal(meal({ name: "B", ingredients: [{ name: "Rizs", quantity: 100, unit: "g" }, { name: "tofu", quantity: 200, unit: "g" }] }));
  const week = sampleWeek();
  week.days = week.days.map(() => ({ breakfast: dishA, dinner: dishB })).slice(0, 1).concat(week.days.slice(1).map(() => ({ breakfast: meal({ ingredients: [{ name: "só", quantity: 1, unit: "tk" }] }), dinner: meal({ ingredients: [{ name: "só", quantity: 1, unit: "tk" }] }) })));
  const parsedWeek = Domain.parseWeek(week);
  const items = Domain.aggregateShopping(parsedWeek, ["só"]);
  assert.deepEqual(plain(items.map((item) => [item.key, item.quantity])), [["rizs|g", 400], ["tofu|g", 200]]);

  // 400 g rizs = 0,8 csomag az 500 g-os, 1000 Ft-os csomagból → 800 Ft a hétre; tofu nincs párosítva.
  const priceMap = { "rizs|g": { id: 1, name: "Rizs", amount: "500 g", price: 1000, packs: 1, fraction: 0.8 } };
  const costA = Domain.mealCost(parsedWeek.days[0].breakfast, items, priceMap);
  const costB = Domain.mealCost(parsedWeek.days[0].dinner, items, priceMap);
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≈ ${expected}`);
  near(costA.sum, 600);
  assert.equal(costA.missing, 0, "az alapkészlet nem számít hiányzónak");
  near(costB.sum, 200);
  assert.equal(costB.missing, 1);
  near(costA.sum + costB.sum, 800); // a receptek ára együtt kiadja a heti költséget
  assert.equal(Domain.mealCost(parsedWeek.days[1].dinner, items, priceMap), null, "ár nélküli ételnél nincs összeg");

  assert.deepEqual(plain(Domain.cartTotal(items, priceMap)), { total: 1000, missing: 1 });
  assert.deepEqual(plain(Domain.cartItems(items, priceMap)), [{ productId: 1, quantity: 1 }]);
});

test("árak elavulása: a lista változása után az árak elavultak", () => {
  const week = sampleWeek();
  const items = Domain.aggregateShopping(week, []);
  const prices = { signature: Domain.shoppingSignature(items), map: {} };
  assert.equal(Domain.arePricesStale(prices, items), false);
  week.days[0].dinner.feedback = FEEDBACK.REJECTED;
  assert.equal(Domain.arePricesStale(prices, Domain.aggregateShopping(week, [])), true);
  assert.equal(Domain.arePricesStale(null, items), false);
});

test("Kifli-keresés: a válasz alakjától függetlenül csak érvényes jelöltek maradnak", () => {
  const items = [{ key: "a|g", name: "a" }, { key: "b|g", name: "b" }];
  const payload = { results: [{ products: [{ productId: 5, productName: "A", textualAmount: "1 kg", price: 990, inStock: true }, { productId: 6, productName: "elfogyott", price: 100, inStock: false }, { productId: "x", price: 5 }, { productId: 7, price: -1 }] }] };
  const parsed = plain(Domain.parseSearchPayload(payload, items));
  assert.deepEqual(parsed[0].candidates, [{ id: 5, name: "A", amount: "1 kg", price: 990 }]);
  assert.deepEqual(parsed[1].candidates, []);
  assert.deepEqual(plain(Domain.parseSearchPayload(JSON.stringify(payload), items))[0].candidates.length, 1, "szövegként érkező válasz");
  assert.deepEqual(plain(Domain.parseSearchPayload("nem json", items)).map((item) => item.candidates.length), [0, 0]);
  assert.deepEqual(plain(Domain.parseSearchPayload(null, items)).map((item) => item.candidates.length), [0, 0]);
});

test("termékválasztás: csak a Kifli által visszaadott termék fogadható el", () => {
  const items = [{ key: "a|g", candidates: [{ id: 5, name: "A", amount: "1 kg", price: 990 }] }, { key: "b|g", candidates: [{ id: 8, name: "B", amount: "", price: 100 }] }];
  const answer = [{ index: 0, productId: 5, packs: 500, fraction: 0.001 }, { index: 1, productId: 999, packs: 1, fraction: 1 }, { index: 7, productId: 5 }, { index: null, productId: 5 }, null, "szöveg"];
  const map = plain(Domain.parseProductChoices(answer, items));
  assert.deepEqual(Object.keys(map), ["a|g"], "ismeretlen termék és index kimarad");
  assert.equal(map["a|g"].packs, MAX_PACKS, "a csomagszám felső határa");
  assert.ok(map["a|g"].fraction >= 0.02);
  assert.deepEqual(Object.keys(plain(Domain.parseProductChoices({ choices: [{ index: 1, productId: "8", packs: 2, fraction: 1.5 }] }, items))), ["b|g"], "objektumba csomagolt tömb");
});

test("kosárlink: csak a Kifli saját https címe", () => {
  assert.equal(Domain.isKifliUrl("https://www.kifli.hu/rendeles"), true);
  assert.equal(Domain.isKifliUrl("https://kifli.hu/"), true);
  assert.equal(Domain.isKifliUrl("http://www.kifli.hu/"), false);
  assert.equal(Domain.isKifliUrl("https://evil.example/kifli.hu"), false);
  assert.equal(Domain.isKifliUrl("https://kifli.hu.evil.example/"), false);
  assert.equal(Domain.isKifliUrl("javascript:alert(1)"), false);
  assert.equal(Domain.extractCheckoutUrl({ note: "https://evil.example/x", url: "https://www.kifli.hu/kosar" }), "https://www.kifli.hu/kosar");
  assert.equal(Domain.extractCheckoutUrl({ url: "https://evil.example/x" }), "");
  assert.equal(Domain.extractCheckoutUrl(null), "");
});

test("csere ellenőrzése: visszautasított, ismétlődő vagy túl hosszú étel nem jó", () => {
  const candidate = Domain.parseMeal(meal({ name: "Gulyás" }));
  assert.equal(Domain.swapProblem(candidate, ["Lecsó"], []), null);
  assert.match(Domain.swapProblem(candidate, ["gulyás "], []), /már szerepel/);
  assert.match(Domain.swapProblem(candidate, [], ["GULYÁS"]), /nem vált be/);
  assert.match(Domain.swapProblem(Domain.parseMeal(meal({ minutes: 45 })), [], []), /45 perces/);
});

test("mai nap és formátumok", () => {
  assert.equal(Domain.todayIndex(new Date(2026, 11, 7)), 0, "2026. december 7. hétfő");
  assert.equal(Domain.todayIndex(new Date(2026, 11, 13)), 6, "vasárnap");
  assert.equal(Domain.formatQuantity(0.25, "kg"), "0.3 kg");
  assert.match(Domain.formatFt(1234.6), /^1\s?235 Ft$/);
});
