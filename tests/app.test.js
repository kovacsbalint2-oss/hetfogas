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
  const broken = generatedDays((meal) => ({ ...meal, ingredients: [{ name: "kolbász", quantity: -70, unit: "g" }] }));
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

test("megosztás: az újabb megosztott állapotot átveszi, a régebbit felülírja a sajátjával", async () => {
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

test("megosztás: ha közben másik eszközön új hét készült, nem írja felül", async () => {
  const db = fakeDb();
  const app = await startApp({ capabilities: { db } });
  const other = Domain.defaultState();
  other.updatedAt = Date.now() + 60000;
  other.week.sample = false;
  other.week.createdAt = 999;
  other.week.days[0].breakfast.name = "A másik eszköz hete";
  db.store.json = JSON.stringify(other);

  app.button(app.meals()[0], "Bevált").click();
  await until(() => app.meals()[0].querySelector("h3").textContent === "A másik eszköz hete", "a másik hét betöltése");
  assert.equal(JSON.parse(db.store.json).week.createdAt, 999, "a megosztott hét érintetlen");
  assert.match(app.byId("sync").textContent, /másik eszközön új hét készült/);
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
