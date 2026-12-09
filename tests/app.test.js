/* Integrációs tesztek: az összeállított alkalmazás fut jsdomban, utánzott Claude- és Kifli-képességekkel.
   Valódi szolgáltatást egyik teszt sem hív. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeDb, fakeKifli, fakeSample, loadDomain, startApp, until } = require("./helpers.js");

const { Domain, CATEGORY } = loadDomain();
const clone = (value) => JSON.parse(JSON.stringify(value));

/* Érvényes, a mintahéttől eltérő nevű generált hét a modell válaszaként. */
function generatedDays(change = (meal) => meal) {
  return clone(Domain.defaultState().week.days).map((day) => ({
    breakfast: change({ ...day.breakfast, name: "Új " + day.breakfast.name }, "breakfast"),
    dinner: change({ ...day.dinner, name: "Új " + day.dinner.name }, "dinner"),
  }));
}

test("mintahét: 7 nap, 14 étel, mind 20 percen belül, tápértékkel és zöld szabályokkal", async () => {
  const app = await startApp();
  assert.equal(app.document.querySelectorAll(".day").length, 7);
  for (const meal of app.meals()) {
    const minutes = parseInt(meal.querySelector(".min").textContent, 10);
    assert.ok(minutes > 0 && minutes <= 20, meal.querySelector("h3").textContent);
    assert.ok(meal.querySelector(".nut"), "van tápérték");
  }
  const rules = [...app.document.querySelectorAll("#rules li")];
  assert.equal(rules.length, 5);
  assert.ok(rules.every((rule) => rule.classList.contains("ok")));
  assert.ok(app.document.querySelector(".hero h2").textContent.length > 3);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("Claude nélkül: betölt, a generálás érthető üzenetet ad, a gombok nem ragadnak be", async () => {
  const app = await startApp();
  app.byId("gen").click();
  await until(() => /Claude kell/.test(app.byId("status").textContent), "hibaüzenet");
  assert.equal(app.byId("gen").disabled, false);
  app.byId("price2").click();
  await until(() => /Kifli ebből a nézetből nem érhető el/.test(app.byId("status").textContent), "Kifli-hibaüzenet");
  assert.equal(app.byId("price2").disabled, false);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("árak: minden kártyán ár, a végösszeg és a receptár a számítás szerint", async () => {
  const kifli = fakeKifli();
  const app = await startApp({ capabilities: { sample: fakeSample(), mcp: kifli } });
  assert.match(app.document.querySelector(".meal .tag").textContent, /nincs lekérve/);

  app.byId("price2").click();
  await until(() => !app.byId("sum").hidden, "árak megérkeztek");
  assert.ok(kifli.calls.search.every((input) => input.queries.length <= 4), "egy hívásban legfeljebb 4 keresés");

  const state = app.app.Store.get();
  const items = app.app.Domain.shoppingItems(state);
  assert.equal(app.document.querySelectorAll("#shop li").length, items.length);
  assert.equal(app.byId("sumval").textContent, app.app.Domain.formatFt(items.length * 1000), "tételenként 1 csomag, 1000 Ft");

  const firstMeal = state.week.days[0].breakfast;
  const expected = app.app.Domain.mealCost(firstMeal, items, state.prices.map);
  assert.ok(app.meals()[0].querySelector(".tag").textContent.includes(app.app.Domain.formatFt(expected.sum)));

  const names = [...app.document.querySelectorAll("#shop label")].map((label) => label.firstChild.textContent);
  for (const kept of ["fagyasztott zöldborsó", "csicseriborsó konzerv", "csökkentett sótartalmú szójaszósz"]) assert.ok(names.includes(kept), kept);
  assert.ok(!names.includes("olívaolaj"));
  assert.deepEqual(app.errors, []);
  app.close();
});

test("kosár: egyszer tölt, másodszorra figyelmeztet, megerősítés után tölt újra", async () => {
  const kifli = fakeKifli();
  const app = await startApp({ capabilities: { sample: fakeSample(), mcp: kifli } });
  app.byId("price").click();
  await until(() => !app.byId("cart").hidden && !app.byId("cart").disabled, "kosár gomb");
  const itemCount = app.document.querySelectorAll("#shop li").length;

  app.byId("cart").click();
  await until(() => /a Kifli-kosaradban van/.test(app.byId("kstatus").textContent), "kosár megtelt");
  assert.equal(kifli.calls.cart.length, 1);
  assert.equal(kifli.calls.cart[0].length, itemCount);
  assert.ok(kifli.calls.cart[0].every((item) => Number.isInteger(item.productId) && item.quantity >= 1));
  assert.equal(app.byId("kstatus").querySelector("a").href, "https://www.kifli.hu/rendeles");

  app.byId("cart").click();
  await until(() => /duplán/.test(app.byId("kstatus").textContent), "figyelmeztetés");
  assert.equal(kifli.calls.cart.length, 1, "megerősítés nélkül nincs második töltés");
  assert.equal(app.byId("cart").textContent, "Mégis hozzáadom újra");

  app.byId("cart").click();
  await until(() => kifli.calls.cart.length === 2, "megerősített második töltés");
  app.close();
});

test("kosár: idegen címre mutató link nem jelenik meg", async () => {
  const kifli = fakeKifli({ get_checkout_link: () => ({ url: "https://evil.example/kosar" }) });
  const app = await startApp({ capabilities: { sample: fakeSample(), mcp: kifli } });
  app.byId("price").click();
  await until(() => !app.byId("cart").hidden && !app.byId("cart").disabled, "kosár gomb");
  app.byId("cart").click();
  await until(() => /a Kifli-kosaradban van/.test(app.byId("kstatus").textContent), "kosár megtelt");
  assert.equal(app.byId("kstatus").querySelector("a"), null);
  app.close();
});

test("kosár: sikertelen írás után nincs újrapróbálás, és a hibaüzenet a kosár ellenőrzését kéri", async () => {
  let attempts = 0;
  const kifli = fakeKifli({
    add_items_to_cart: () => {
      attempts += 1;
      throw { code: "server_unavailable", retryable: true };
    },
  });
  const app = await startApp({ capabilities: { sample: fakeSample(), mcp: kifli } });
  app.byId("price").click();
  await until(() => !app.byId("cart").hidden && !app.byId("cart").disabled, "kosár gomb");
  app.byId("cart").click();
  await until(() => /nézd meg a Kifli-kosarat/.test(app.byId("kstatus").textContent), "hibaüzenet");
  assert.equal(attempts, 1);
  assert.equal(app.byId("cart").disabled, false, "a gomb nem ragad be");
  app.close();
});

test("kosár: csere és árfrissítés után is megerősítést kér a mintahéten", async () => {
  const candidate = clone(Domain.defaultState().week.days[0].dinner);
  const kifli = fakeKifli();
  const sample = fakeSample({ swap: () => ({ ...candidate, name: "Csereétel" }) });
  const app = await startApp({ capabilities: { sample, mcp: kifli } });
  app.byId("price").click();
  await until(() => !app.byId("cart").hidden && !app.byId("cart").disabled, "kosár gomb");
  app.byId("cart").click();
  await until(() => kifli.calls.cart.length === 1, "első töltés");

  app.button(app.meals()[0], "Másikat kérek").click();
  await until(() => app.meals()[0].querySelector("h3").textContent === "Csereétel", "csere");
  app.byId("price").click();
  await until(() => !app.byId("cart").disabled && app.byId("cart").textContent === "Újra a kosárba teszem", "frissített árak");
  app.byId("cart").click();
  await until(() => /duplán/.test(app.byId("kstatus").textContent), "figyelmeztetés");
  assert.equal(kifli.calls.cart.length, 1);
  app.close();
});

test("tápérték: üres válasz után nem ír a megosztott tárba, és magától nem kérdez újra", async () => {
  const state = Domain.defaultState();
  state.updatedAt = 5;
  state.week = { ...state.week, id: "5", sample: false, createdAt: 5 };
  state.week.days[0].breakfast.nutrition = null;
  const db = fakeDb({ initial: clone(state) });
  const sample = fakeSample({ nutrition: () => [] });
  const app = await startApp({ capabilities: { db, sample }, localState: clone(state), localSyncedAt: 5 });
  await until(() => sample.prompts.length === 1, "egy kérés");
  for (let round = 0; round < 3; round += 1) await app.app.Store.refresh();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(sample.prompts.length, 1, "nincs ismételt kérés");
  assert.equal(db.store.writes, 0, "nincs üres írás");
  assert.ok(app.button(app.meals()[0], "Tápérték kiszámítása"), "kézzel újraindítható");
  app.close();
});

test("generálás: ha az újrakérés érvénytelen, az első érvényes hét megmarad", async () => {
  const flawed = generatedDays((meal, slot) => (slot === "dinner" ? { ...meal, category: CATEGORY.PROCESSED } : meal));
  const sample = fakeSample({ week: (prompt, callNumber) => (callNumber === 1 ? { days: flawed } : { days: "hiba" }) });
  const app = await startApp({ capabilities: { sample } });
  app.byId("gen").click();
  await until(() => /nem teljesít minden szabályt/.test(app.byId("status").textContent), "figyelmeztetés");
  assert.ok(app.meals()[0].querySelector("h3").textContent.startsWith("Új "));
  app.close();
});

test("elavult árak: visszajelzés után a kártyák jelzik, és a kosár nem tölthető", async () => {
  const kifli = fakeKifli();
  const app = await startApp({ capabilities: { sample: fakeSample(), mcp: kifli } });
  app.byId("price").click();
  await until(() => !app.byId("sum").hidden, "árak");
  const before = app.document.querySelectorAll("#shop li").length;

  app.button(app.meals()[1], "Nem vált be").click();
  assert.ok(app.document.querySelectorAll("#shop li").length < before, "a visszautasított étel lekerül a listáról");
  assert.match(app.meals()[0].querySelector(".tag").textContent, /elavult/);
  assert.equal(app.byId("cart").disabled, true);
  assert.equal(app.byId("cart").textContent, "Előbb frissítsd az árakat");
  await app.app.Actions.fillCart();
  assert.equal(kifli.calls.cart.length, 0, "elavult listával nem megy hívás");
  app.close();
});

test("visszajelzés: a gomb lenyomott állapotú, és a fókusz a helyén marad", async () => {
  const app = await startApp();
  const liked = app.button(app.meals()[0], "Bevált");
  liked.focus();
  liked.click();
  const pressed = app.button(app.meals()[0], "Bevált");
  assert.equal(pressed.getAttribute("aria-pressed"), "true");
  assert.equal(app.document.activeElement, pressed, "újrarajzolás után is ezen a gombon a fókusz");
  assert.match(pressed.getAttribute("aria-label"), /^Bevált: /, "a gomb neve tartalmazza az ételt");
  app.close();
});

test("generálás: szabálysértő hetet egyszer újrakér, és a javítottat fogadja el", async () => {
  const bad = generatedDays((meal, slot) => (slot === "dinner" ? { ...meal, category: CATEGORY.PROCESSED, minutes: 90 } : meal));
  const sample = fakeSample({ week: (prompt, callNumber) => ({ days: callNumber === 1 ? bad : generatedDays() }) });
  const app = await startApp({ capabilities: { sample } });
  app.byId("gen").click();
  await until(() => app.meals()[0].querySelector("h3").textContent.startsWith("Új "), "új hét");
  const weekPrompts = sample.prompts.filter((entry) => entry.kind === "week");
  assert.equal(weekPrompts.length, 2);
  assert.match(weekPrompts[1].prompt, /Az előző javaslatod hibái/);
  assert.ok([...app.document.querySelectorAll("#rules li")].every((rule) => rule.classList.contains("ok")));
  assert.equal(app.byId("status").hidden, true, "nincs figyelmeztetés");
  assert.equal(app.byId("gen").disabled, false);
  app.close();
});

test("generálás: ha másodszorra is szabályt sért, elfogadja, de kiírja a hibákat", async () => {
  const bad = generatedDays((meal, slot) => (slot === "dinner" ? { ...meal, category: CATEGORY.PROCESSED } : meal));
  const app = await startApp({ capabilities: { sample: fakeSample({ week: () => ({ days: bad }) }) } });
  app.byId("gen").click();
  await until(() => /nem teljesít minden szabályt/.test(app.byId("status").textContent), "figyelmeztetés");
  assert.ok(app.document.querySelector("#rules li.bad"));
  app.close();
});

test("generálás: érvénytelen válasz nem írja felül a hetet", async () => {
  const broken = generatedDays((meal) => ({ ...meal, name: "" }));
  const app = await startApp({ capabilities: { sample: fakeSample({ week: () => ({ days: broken }) }) } });
  const firstName = app.meals()[0].querySelector("h3").textContent;
  app.byId("gen").click();
  await until(() => /nem volt használható/.test(app.byId("status").textContent), "hibaüzenet");
  assert.equal(app.meals()[0].querySelector("h3").textContent, firstName);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("csere: visszautasított ételt nem fogad el, újrakér", async () => {
  const candidate = clone(Domain.defaultState().week.days[0].dinner);
  const sample = fakeSample({ swap: (prompt, callNumber) => ({ ...candidate, name: callNumber === 1 ? "Tiltott étel" : "Jó csere" }) });
  const state = Domain.defaultState();
  state.rejectedNames = ["Tiltott étel"];
  state.updatedAt = 1;
  const app = await startApp({ capabilities: { sample }, localState: clone(state) });
  app.button(app.meals()[0], "Másikat kérek").click();
  await until(() => app.meals()[0].querySelector("h3").textContent === "Jó csere", "csere");
  assert.equal(sample.prompts.filter((entry) => entry.kind === "swap").length, 2);
  app.close();
});

test("elkészítés: lépésenként vezet, a részletes magyarázat betöltődik", async () => {
  const app = await startApp({ capabilities: { sample: fakeSample() } });
  app.button(app.meals()[0], "Elkészítés").click();
  await until(() => /Akkor jó, ha/.test(app.byId("sheet").textContent), "részletes útmutató");
  assert.match(app.byId("sheet").textContent, /1\. lépés a\(z\) 2 közül/);
  const next = app.button(app.byId("sheet"), "Következő");
  next.focus();
  next.click();
  assert.match(app.byId("sheet").textContent, /2\. lépés a\(z\) 2 közül/);
  assert.equal(app.document.activeElement.textContent, "Kész", "a fókusz a lépegető gombon marad");
  app.close();
});

test("tápérték: a hiányzó értékeket induláskor egy kérésben pótolja", async () => {
  const state = Domain.defaultState();
  state.week.sample = false;
  state.week.createdAt = 5;
  state.updatedAt = 5;
  for (const meal of Domain.allMeals(state.week)) meal.nutrition = null;
  const sample = fakeSample();
  const app = await startApp({ capabilities: { sample }, localState: clone(state) });
  await until(() => app.meals().every((meal) => meal.querySelector(".nut")), "tápértékek");
  assert.equal(sample.prompts.filter((entry) => entry.kind === "nutrition").length, 1);
  app.close();
});

test("biztonság: a mentett vagy generált szöveg soha nem válik HTML-lé", async () => {
  const state = Domain.defaultState();
  state.updatedAt = 1;
  state.week.days[0].breakfast.name = '<img src=x onerror="window.pwned=1">';
  state.week.days[0].breakfast.why = "<script>window.pwned=1</script>";
  const app = await startApp({ localState: clone(state) });
  assert.equal(app.meals()[0].querySelector("h3").textContent, '<img src=x onerror="window.pwned=1">');
  assert.equal(app.meals()[0].querySelector("img, script"), null);
  assert.equal(app.window.pwned, undefined);
  app.close();
});

test("mentés: sérült böngészős mentéssel is elindul a mintahéttel", async () => {
  for (const localRaw of ["{nem json", JSON.stringify({ week: { days: [1, 2, 3, 4, 5, 6, 7] } }), JSON.stringify({ week: null, settings: { pantry: null } })]) {
    const app = await startApp({ localRaw });
    assert.equal(app.meals().length, 14);
    app.button(app.meals()[0], "Bevált").click();
    assert.deepEqual(app.errors, [], localRaw.slice(0, 20));
    app.close();
  }
});

test("megosztás: az újabb megosztott állapotot átveszi, a saját módosítást kiírja", async () => {
  const remote = Domain.defaultState();
  remote.updatedAt = 500;
  remote.week.sample = false;
  remote.week.createdAt = 400;
  remote.week.days[0].breakfast.name = "Megosztott reggeli";
  const db = fakeDb({ initial: clone(remote) });
  const app = await startApp({ capabilities: { db } });
  await until(() => app.meals()[0].querySelector("h3").textContent === "Megosztott reggeli", "távoli állapot");

  app.button(app.meals()[0], "Bevált").click();
  await until(() => db.store.writes === 1, "írás a megosztott tárba");
  assert.equal(JSON.parse(db.store.json).week.days[0].breakfast.feedback, "ok");
  app.close();
});

test("megosztás: új eszközön a korábbi formátumú megosztott mentést is betölti", async () => {
  const week = Domain.defaultState().week;
  const legacy = {
    settings: { adults: 2, kids: "2, 5", ban: "", tools: "sütő", pantry: "só", budget: 30000 },
    week: { sample: false, days: week.days.map((day) => ({ b: { ...clone(day.breakfast), name: "Régi " + day.breakfast.name }, d: clone(day.dinner) })) },
    banned: ["Valami"],
    liked: [],
    done: {},
    kifli: null,
  };
  const app = await startApp({ capabilities: { db: fakeDb({ initial: legacy }) } });
  await until(() => app.meals()[0].querySelector("h3").textContent.startsWith("Régi "), "régi mentés betöltése");
  assert.equal(app.app.Store.get().settings.budget, 30000);
  assert.deepEqual(clone(app.app.Store.get().rejectedNames), ["Valami"]);
  app.close();
});

test("megosztás: a tár késői válasza előtti koppintás nem írja felül a család hetét", async () => {
  const family = Domain.defaultState();
  family.updatedAt = 500;
  family.week = { ...family.week, id: "400", sample: false, createdAt: 400 };
  family.week.days[0].breakfast.name = "A család reggelije";
  const db = fakeDb({ initial: clone(family) });
  const app = await startApp({ capabilities: { db }, capabilityDelayMs: { db: 150 } });

  app.button(app.meals()[0], "Bevált").click(); // a tár még nem válaszolt
  await until(() => app.meals()[0].querySelector("h3").textContent === "A család reggelije", "a család hete betöltődik");
  await app.app.Store.refresh();
  assert.equal(JSON.parse(db.store.json).week.days[0].breakfast.name, "A család reggelije");
  assert.equal(db.store.writes, 0, "a mintahét nem került a megosztott tárba");
  app.close();
});

test("megosztás: felhasználói művelet nélkül (tápérték pótlása) sem írja felül a család hetét", async () => {
  const stale = Domain.defaultState();
  stale.updatedAt = 100;
  stale.week = { ...stale.week, id: "90", sample: false, createdAt: 90 };
  stale.week.days[0].breakfast.name = "Régi helyi reggeli";
  stale.week.days[0].breakfast.nutrition = null;
  const family = Domain.defaultState();
  family.updatedAt = 500;
  family.week = { ...family.week, id: "400", sample: false, createdAt: 400 };
  family.week.days[0].breakfast.name = "A család reggelije";
  const db = fakeDb({ initial: clone(family) });
  const app = await startApp({ capabilities: { db, sample: fakeSample() }, capabilityDelayMs: { db: 150 }, localState: clone(stale), localSyncedAt: 100 });
  await until(() => app.meals()[0].querySelector("h3").textContent === "A család reggelije", "a család hete betöltődik");
  await app.app.Store.refresh();
  assert.equal(JSON.parse(db.store.json).week.id, "400");
  assert.equal(db.store.writes, 0);
  app.close();
});

test("megosztás: frissítés után a régi formátumú megosztott mentés győz a régi helyi mentés felett", async () => {
  const week = Domain.defaultState().week;
  const oldMeal = (meal, name) => ({ name, min: meal.minutes, cat: meal.category, why: meal.why, kid: meal.kidNote, ing: meal.ingredients.map((item) => ({ n: item.name, q: item.quantity, u: item.unit })), nut: { kcal: 400, p: 20, c: 40, f: 10, r: 5 }, steps: meal.steps, fb: null });
  const oldState = (label) => ({
    settings: { adults: 2, kids: "2, 5", ban: "", tools: "sütő", pantry: "só", budget: 30000 },
    week: { sample: false, days: week.days.map((day) => ({ b: oldMeal(day.breakfast, label + " " + day.breakfast.name), d: oldMeal(day.dinner, day.dinner.name) })) },
    banned: [],
    liked: [],
    done: {},
    kifli: null,
  });
  const db = fakeDb({ initial: oldState("Megosztott") });
  const app = await startApp({ capabilities: { db }, localState: oldState("Helyi") });
  await until(() => app.meals()[0].querySelector("h3").textContent.startsWith("Megosztott "), "a megosztott hét betöltődik");
  assert.equal(app.meals()[0].querySelector(".nut dd").textContent, "400 kcal", "a régi mezőnevek végig betöltődnek");

  app.button(app.meals()[0], "Bevált").click();
  await until(() => db.store.writes === 1, "írás");
  assert.ok(JSON.parse(db.store.json).week.days[0].breakfast.name.startsWith("Megosztott "));
  app.close();
});

test("megosztás: a most kért új hét elsőbbséget élvez egy másik eszköz korábbi hetével szemben", async () => {
  const db = fakeDb();
  const app = await startApp({ capabilities: { db, sample: fakeSample({ week: () => ({ days: generatedDays() }) }) } });
  const other = Domain.defaultState();
  other.updatedAt = Date.now() + 60000;
  other.week = { ...other.week, id: "999", sample: false, createdAt: 999 };
  db.store.json = JSON.stringify(other);

  app.byId("gen").click();
  await until(() => db.store.writes >= 1, "az új hét kiírása");
  assert.ok(JSON.parse(db.store.json).week.days[0].breakfast.name.startsWith("Új "));
  app.close();
});

test("megosztás: a sikertelen írás jelzése eltűnik, amikor a mentés újra sikerül", async () => {
  const db = fakeDb();
  const originalDoc = db.doc;
  let failing = true;
  db.doc = () => {
    const doc = originalDoc();
    return { get: doc.get, set: (value) => (failing ? Promise.reject(new Error("nem megy")) : doc.set(value)) };
  };
  const app = await startApp({ capabilities: { db } });
  app.button(app.meals()[0], "Bevált").click();
  await until(() => !app.byId("sync").hidden, "hiba látszik");
  failing = false;
  await app.app.Store.refresh();
  assert.equal(app.byId("sync").hidden, true);
  assert.equal(db.store.writes, 1, "az elmaradt írás pótolva");
  app.close();
});

test("megosztás: ha közben másik eszközön új hét készült, nem írja felül", async () => {
  const db = fakeDb();
  const app = await startApp({ capabilities: { db } });
  const other = Domain.defaultState();
  other.updatedAt = Date.now() + 60000;
  other.week = { ...other.week, id: "999", sample: false, createdAt: 999 };
  other.week.days[0].breakfast.name = "A másik eszköz hete";
  db.store.json = JSON.stringify(other);

  app.button(app.meals()[0], "Bevált").click();
  await until(() => app.meals()[0].querySelector("h3").textContent === "A másik eszköz hete", "a másik hét betöltése");
  assert.equal(JSON.parse(db.store.json).week.createdAt, 999, "a megosztott hét érintetlen");
  assert.match(app.byId("sync").textContent, /másik eszközön megváltozott/);
  app.close();
});

test("megosztás: a sikertelen írás látható", async () => {
  const app = await startApp({ capabilities: { db: fakeDb({ failWrites: true }) } });
  app.button(app.meals()[0], "Bevált").click();
  await until(() => !app.byId("sync").hidden, "megosztási hiba");
  assert.match(app.byId("sync").textContent, /megosztás most nem működik/);
  app.close();
});

test("beállítások: a 0 Ft keret menthető, a félig beírt szöveget az újrarajzolás nem törli", async () => {
  const app = await startApp();
  app.button(app.document, "Beállítások").click();
  app.byId("s-pantry").value = "só, cukor";
  app.app.Actions.setFeedback(0, "breakfast", "ok"); // újrarajzolás mentés előtt
  assert.equal(app.byId("s-pantry").value, "só, cukor");
  app.byId("s-budget").value = "0";
  app.byId("s-adults").value = "-3";
  app.byId("save").click();
  const settings = app.app.Store.get().settings;
  assert.equal(settings.budget, 0);
  assert.equal(settings.adults, 2, "érvénytelen létszám helyett alapérték");
  assert.equal(settings.pantry, "só, cukor");
  assert.equal(app.byId("s-adults").value, "2", "az űrlap a mentett értéket mutatja");
  app.close();
});

test("nézetváltás: a kiválasztott fül jelölve van, a nézetek váltanak", async () => {
  const app = await startApp();
  app.button(app.document.querySelector(".tabs"), "Bevásárlás").click();
  assert.equal(app.byId("v-list").hidden, false);
  assert.equal(app.byId("v-week").hidden, true);
  assert.equal(app.document.querySelector('.tabs [aria-current="page"]').textContent, "Bevásárlás");
  app.close();
});
