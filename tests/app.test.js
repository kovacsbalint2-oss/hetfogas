// Az alkalmazás füsttesztje szimulált böngészőben (jsdom).
// A Claude futtatókörnyezetét (sample, mcp) utánzatok helyettesítik: valódi Kifli- vagy Claude-hívás nem történik.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const file = path.join(__dirname, "..", "app", "index.html");
const html = fs.readFileSync(file, "utf8").replace(/<link rel="stylesheet"[^>]*>/, "");
const errors = [];
const calls = { search: 0, added: null, checkout: 0 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const dom = new JSDOM(html, {
  url: "https://hetfogas.test/",
  runScripts: "dangerously",
  pretendToBeVisual: true,
  beforeParse(w) {
    w.scrollTo = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    w.addEventListener("error", (e) => errors.push(e.message));
    const sample = {
      json: async (prompt) => {
        if (prompt.includes("válassz terméket")) {
          const data = JSON.parse(prompt.split("Adatok: ")[1].split("\nMinden hozzávalóra")[0]);
          return data.map((d) => ({ i: d.i, productId: d.c[0].id, packs: 1, frac: 0.5 }));
        }
        if (prompt.includes("Magyarázd el")) {
          return { steps: [
            { t: "Vágd fel", how: "Apróra.", min: 3, done: "kész", kid: "" },
            { t: "Süsd meg", how: "Közepes lángon.", min: 8, done: "aranybarna", kid: "" },
          ] };
        }
        return {};
      },
    };
    let nextId = 1000;
    const mcp = {
      callTool: async (server, tool, input) => {
        assert.equal(server, "Kifli");
        if (tool === "batch_search_products") {
          calls.search++;
          assert.ok(input.queries.length <= 4, "egy hívásban legfeljebb 4 keresés");
          return { payload: { results: input.queries.map((q) => ({ products: [
            { productId: nextId++, productName: "Teszt " + q.keyword, textualAmount: "500 g", price: 1000, inStock: true },
          ] })) } };
        }
        if (tool === "add_items_to_cart") { calls.added = input.items; return { payload: { ok: true } }; }
        if (tool === "get_checkout_link") { calls.checkout++; return { payload: { url: "https://www.kifli.hu/rendeles" } }; }
        throw new Error("váratlan eszköz: " + tool);
      },
    };
    w.claude = { use: async (name) => (name === "sample" ? sample : name === "mcp" ? mcp : null) };
  },
});

const d = dom.window.document;
const $ = (id) => d.getElementById(id);

(async () => {
  await wait(250);

  // 1. Mintahét: 7 nap, 14 étel, mind 20 percen belül, tápértékkel.
  assert.equal(d.querySelectorAll(".day").length, 7, "7 nap");
  const meals = [...d.querySelectorAll(".meal")];
  assert.equal(meals.length, 14, "14 étel");
  for (const m of meals) {
    const min = parseInt(m.querySelector(".min").textContent, 10);
    assert.ok(min > 0 && min <= 20, "legfeljebb 20 perc: " + m.querySelector("h3").textContent);
    assert.ok(m.querySelector(".nut"), "van tápérték: " + m.querySelector("h3").textContent);
  }

  // 2. Heti szabályok: a mintahét mindet teljesíti.
  const rules = [...d.querySelectorAll("#rules li")];
  assert.equal(rules.length, 5, "5 szabály");
  assert.equal(rules.filter((r) => r.classList.contains("bad")).length, 0, "nincs megszegett szabály");

  // 3. A nyitókép a mai vacsorát mutatja.
  assert.ok(d.querySelector(".hero h2").textContent.length > 3, "nyitókép étellel");

  // 4. Ár lekérés előtt nincs ár, utána minden kártyán van.
  assert.match(d.querySelector(".meal .tag").textContent, /nincs lekérve/);
  $("price2").click();
  await wait(1800);
  assert.ok(calls.search >= 5, "több keresési hívás a Kifli felé");
  const tags = [...d.querySelectorAll(".meal .tag")];
  assert.ok(tags.every((t) => /Ft/.test(t.textContent)), "minden kártyán ár");
  assert.match($("sumval").textContent, /Ft/, "kosár végösszeg");
  assert.ok(!$("sum").hidden, "összegsáv látszik");

  // 5. Bevásárlólista: az alapkészlet nincs rajta, minden sorhoz van termék.
  const rows = [...d.querySelectorAll("#shop li")];
  assert.ok(rows.length > 20, "van elég tétel a listán");
  assert.ok(!rows.some((r) => /^(olívaolaj|fahéj|méz|vaj|fokhagyma)/i.test(r.querySelector("label").textContent)), "alapkészlet kiszűrve");
  assert.ok(rows.every((r) => r.querySelector(".prod")), "minden sorhoz termék");
  // Regresszió: az alapkészlet ("bors", "só") nem szűrhet ki olyan hozzávalót, amelynek csak része a szó.
  const names = rows.map((r) => r.querySelector("label").firstChild.textContent);
  for (const must of ["fagyasztott zöldborsó", "csicseriborsó konzerv", "csökkentett sótartalmú szójaszósz"]) {
    assert.ok(names.includes(must), "a listán marad: " + must);
  }

  // 6. Kosártöltés: minden párosított tétel egy hívásban megy, utána link és letiltott gomb.
  $("cart").click();
  await wait(400);
  assert.equal(calls.added.length, rows.length, "minden tétel a kosárba került");
  assert.ok(calls.added.every((i) => Number.isInteger(i.productId) && i.quantity >= 1), "érvényes tételek");
  assert.equal(calls.checkout, 1, "kosárlink lekérve");
  assert.ok($("kstatus").querySelector('a[href^="https://"]'), "https kosárlink");
  // Regresszió: ismételt kattintás nem tölt újra megerősítés nélkül.
  const firstFill = calls.added;
  calls.added = null;
  $("cart").click();
  await wait(200);
  assert.equal(calls.added, null, "második kattintás nem ad hozzá semmit");
  assert.match($("kstatus").textContent, /duplán/, "figyelmeztet a duplázásra");
  assert.equal($("cart").textContent, "Mégis hozzáadom újra");
  assert.ok(firstFill.length > 0);

  // 7. Elkészítés: lépésenkénti nézet, részletes magyarázattal.
  d.querySelector(".meal .btn.primary").click();
  await wait(400);
  const cook = d.querySelector(".cook");
  assert.ok(cook, "elkészítés nézet megnyílt");
  assert.match(cook.textContent, /1\. lépés a\(z\) 2 közül/);
  assert.match(cook.textContent, /Akkor jó, ha/);

  // 8. Visszajelzés: a „Nem vált be" étel lekerül a listáról.
  const before = d.querySelectorAll("#shop li").length;
  [...d.querySelectorAll(".meal .fbk .btn")].find((b) => b.textContent === "Nem vált be").click();
  await wait(100);
  assert.ok(d.querySelectorAll("#shop li").length < before, "kevesebb tétel a listán");
  assert.ok(d.querySelector('.meal .fbk .btn[aria-pressed="true"]'), "a visszajelzés gombja lenyomott állapotú");
  // Regresszió: elavult árakkal a kosár gomb le van tiltva, és kattintásra sem tölt.
  assert.ok($("cart").disabled, "elavult árakkal nincs kosártöltés");
  assert.equal($("cart").textContent, "Előbb frissítsd az árakat");
  $("cart").disabled = false;
  $("cart").click();
  await wait(200);
  assert.equal(calls.added, null, "elavult listával nem megy hívás a kosárba");

  // A kosárlink csak a Kifli saját címére mutathat.
  assert.equal(dom.window.isKifliUrl("https://www.kifli.hu/rendeles"), true);
  assert.equal(dom.window.isKifliUrl("https://evil.example/kifli.hu"), false);
  assert.equal(dom.window.isKifliUrl("http://www.kifli.hu/"), false);
  assert.equal(dom.window.isPantryItem("őrölt bors", ["só", "bors"]), true);
  assert.equal(dom.window.isPantryItem("vajbab", ["vaj"]), false);

  assert.deepEqual(errors, [], "nincs futásidejű hiba");
  console.log("Minden ellenőrzés rendben (8 csoport).");
})().catch((e) => { console.error("HIBA:", e.message); process.exit(1); });
