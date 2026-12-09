/* Közös teszt-segédek: a tiszta logika betöltése Node-ban, és az összeállított alkalmazás indítása jsdomban. */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const { build, SRC } = require("../build.js");

/* A konstansok, a mintahét és a Domain modul betöltése böngésző nélkül. */
function loadDomain() {
  const source = ["constants.js", "sample-week.js", "domain.js"].map((name) => fs.readFileSync(path.join(SRC, "js", name), "utf8")).join("\n");
  return vm.runInNewContext(`${source}\n({ Domain, MAX_MINUTES, WEEK_RULES, CATEGORY, FEEDBACK, DEFAULT_SETTINGS, MAX_PACKS, STATE_VERSION });`, { URL });
}

const APP_HTML = build().replace(/<link rel="stylesheet"[^>]*>/, "");

/* Feltételre várunk fix várakozás helyett. */
async function until(condition, message = "feltétel", timeoutMs = 4000) {
  const start = Date.now();
  for (;;) {
    if (condition()) return;
    if (Date.now() - start > timeoutMs) throw new Error("Időtúllépés: " + message);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/* Utánzott nyelvi modell: a kérés szövege alapján a megfelelő kezelőt hívja. */
function fakeSample(handlers = {}) {
  const prompts = [];
  const route = (prompt) => {
    if (prompt.includes("heti étrendet")) return "week";
    if (prompt.includes("Javasolj egy másik ételt")) return "swap";
    if (prompt.includes("válassz terméket")) return "productChoice";
    if (prompt.includes("Magyarázd el lépésről lépésre")) return "guide";
    if (prompt.includes("elkészítési lépéseit")) return "steps";
    if (prompt.includes("tápértékét")) return "nutrition";
    return "unknown";
  };
  const defaults = {
    productChoice: (prompt) => {
      const items = JSON.parse(prompt.split("Adatok: ")[1].split("\n")[0]);
      return items.map((item) => ({ index: item.index, productId: item.candidates[0].id, packs: 1, fraction: 0.5 }));
    },
    guide: () => ({
      steps: [
        { task: "Vágd fel", how: "Apróra.", minutes: 3, doneWhen: "kész", kidNote: "" },
        { task: "Süsd meg", how: "Közepes lángon.", minutes: 8, doneWhen: "aranybarna", kidNote: "" },
      ],
    }),
    steps: () => ({ steps: ["Első lépés", "Második lépés"] }),
    nutrition: (prompt) => {
      const meals = JSON.parse(prompt.split("Ételek: ")[1].split("\n")[0]);
      return meals.map((meal) => ({ index: meal.index, kcal: 400, protein: 20, carbs: 40, fat: 10, fibre: 5 }));
    },
  };
  return {
    prompts,
    json: async (prompt) => {
      const kind = route(prompt);
      prompts.push({ kind, prompt });
      const handler = handlers[kind] || defaults[kind];
      if (!handler) throw new Error("nincs kezelő: " + kind);
      return handler(prompt, prompts.filter((entry) => entry.kind === kind).length);
    },
  };
}

/* Utánzott Kifli-csatlakozó. */
function fakeKifli(overrides = {}) {
  const calls = { search: [], cart: [], checkout: 0 };
  let nextProductId = 1000;
  const tools = {
    batch_search_products: (input) => {
      calls.search.push(input);
      return {
        results: input.queries.map((query) => ({
          products: [{ productId: nextProductId++, productName: "Teszt " + query.keyword, textualAmount: "500 g", price: 1000, inStock: true }],
        })),
      };
    },
    add_items_to_cart: (input) => {
      calls.cart.push(input.items);
      return { ok: true };
    },
    get_checkout_link: () => {
      calls.checkout += 1;
      return { url: "https://www.kifli.hu/rendeles" };
    },
    ...overrides,
  };
  return {
    calls,
    callTool: async (server, tool, input) => {
      if (server !== "Kifli") throw new Error("váratlan szerver: " + server);
      return { payload: await tools[tool](input) };
    },
  };
}

/* Utánzott megosztott tár egyetlen dokumentummal. */
function fakeDb({ initial = null, failWrites = false } = {}) {
  const store = { json: initial ? JSON.stringify(initial) : null, writes: 0 };
  return {
    store,
    doc: () => ({
      get: async () => ({ data: () => (store.json ? { json: store.json } : null) }),
      set: async (value) => {
        if (failWrites) throw new Error("írás sikertelen");
        store.json = value.json;
        store.writes += 1;
      },
    }),
  };
}

/* Az alkalmazás indítása. `capabilities`: név → utánzat; ha null, nincs window.claude (sima böngésző). */
async function startApp({ capabilities = null, capabilityDelayMs = {}, localState, localRaw, localSyncedAt } = {}) {
  const errors = [];
  const dom = new JSDOM(APP_HTML, {
    url: "https://hetfogas.test/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.scrollTo = () => {};
      window.HTMLDialogElement.prototype.showModal = function showModal() {
        this.open = true;
      };
      window.HTMLDialogElement.prototype.close = function close() {
        this.open = false;
      };
      window.addEventListener("error", (event) => errors.push(event.message));
      window.addEventListener("unhandledrejection", (event) => errors.push("unhandled: " + (event.reason && event.reason.message)));
      if (localState) window.localStorage.setItem("menu-state", JSON.stringify(localState));
      if (localRaw !== undefined) window.localStorage.setItem("menu-state", localRaw);
      if (localSyncedAt !== undefined) window.localStorage.setItem("hetfogas-synced-at", String(localSyncedAt));
      if (capabilities) {
        window.claude = {
          use: async (name) => {
            if (capabilityDelayMs[name]) await new Promise((resolve) => setTimeout(resolve, capabilityDelayMs[name]));
            return capabilities[name] || null;
          },
        };
      }
    },
  });
  const { window } = dom;
  const document = window.document;
  const app = window.__hetfogas;
  await until(() => document.querySelectorAll(".meal").length === 14, "a hét kirajzolása");
  await new Promise((resolve) => setTimeout(resolve, 20)); // az indulás aszinkron része (tár, tápérték)
  return {
    window,
    document,
    app,
    errors,
    byId: (id) => document.getElementById(id),
    meals: () => [...document.querySelectorAll(".meal")],
    button: (root, label) => [...root.querySelectorAll("button")].find((element) => element.textContent === label),
    close: () => window.close(),
  };
}

module.exports = { fakeDb, fakeKifli, fakeSample, loadDomain, startApp, until };
