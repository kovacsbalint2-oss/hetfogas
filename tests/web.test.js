/* Az önálló webalkalmazás kliense és szervere együtt: a webes build fut jsdomban, a fetch hívásai
   közvetlenül a szerver kéréskezelőjéhez mennek (memóriabeli adatbázis, utánzott nyelvi modell). */
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { build } = require("../build.js");
const { createApp } = require("../server/app.js");
const { createRepo } = require("../server/repo.js");
const { createMemoryPool } = require("../server/dev.js");
const { createFakeLlm } = require("../server/fake-llm.js");
const { until } = require("./helpers.js");

const WEB_HTML = build("web").replace(/<link rel="stylesheet"[^>]*>/, "");
const PASSWORD = "nagyon-titkos-jelszo";

function createServer(config = {}) {
  const llm = createFakeLlm();
  const app = createApp({ repo: createRepo(createMemoryPool()), llm, config: { secureCookies: false, ...config } });
  return { app, llm };
}

/* Egy bejelentkezett böngésző: a süti a "böngészőé", a fetch a szerver kezelőjét hívja. */
async function openApp(server, email, { inviteCode } = {}) {
  let cookie = "";
  const errors = [];

  async function callServer(method, path, body) {
    const headers = { "content-type": "application/json", "x-hetfogas": "1", ...(cookie ? { cookie } : {}) };
    const response = await server.app.handle({ method, path, headers, body, ip: "203.0.113.7" });
    const setCookie = response.headers["Set-Cookie"];
    if (setCookie) cookie = setCookie.split(";")[0].endsWith("=") ? "" : setCookie.split(";")[0];
    return response;
  }

  const registered = await callServer("POST", "/auth/register", { email, password: PASSWORD, acceptedPrivacy: true, inviteCode });
  assert.equal(registered.status, 201);

  const dom = new JSDOM(WEB_HTML, {
    url: "https://hetfogas.test/app/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.scrollTo = () => {};
      window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
      window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
      window.addEventListener("error", (event) => errors.push(event.message));
      window.fetch = async (url, options = {}) => {
        assert.equal(options.headers["X-Hetfogas"], "1", "a kliens minden kérésnél küldi a saját fejlécét");
        const response = await callServer(options.method || "GET", String(url).replace(/^\/api/, ""), options.body ? JSON.parse(options.body) : undefined);
        return { status: response.status, ok: response.status >= 200 && response.status < 300, json: async () => response.body };
      };
    },
  });
  const { window } = dom;
  const document = window.document;
  await until(() => document.querySelectorAll(".meal").length === 14, "a hét kirajzolása");
  await until(() => !document.getElementById("account").hidden, "fiókadatok");
  return {
    window,
    document,
    errors,
    callServer,
    byId: (id) => document.getElementById(id),
    meals: () => [...document.querySelectorAll(".meal")],
    button: (root, label) => [...root.querySelectorAll("button")].find((element) => element.textContent === label),
    close: () => window.close(),
  };
}

test("web: bejelentkezve a mintahét látszik, a Kifli-elemek rejtve, a fiókadatok megjelennek", async () => {
  const server = createServer();
  const app = await openApp(server, "anna@pelda.hu");
  assert.equal(app.byId("wbar").hidden, true);
  assert.equal(app.byId("kifli-bar").hidden, true);
  assert.equal(app.document.querySelector(".meal .tag"), null, "nincs ársor");
  assert.match(app.byId("account-email").textContent, /anna@pelda\.hu/);
  assert.match(app.byId("account-invite").textContent, /Meghívókód/);
  assert.match(app.byId("list-note").textContent, /kimásolhatod/);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("web: új hét a szerveren keresztül készül, és a háztartás másik tagja is látja", async () => {
  const server = createServer();
  const anna = await openApp(server, "anna@pelda.hu");
  anna.byId("gen").click();
  await until(() => anna.meals()[0].querySelector("h3").textContent.includes("1. változat"), "új hét");
  assert.equal(server.llm.calls.filter((call) => call.prompt.includes("heti étrendet")).length, 1);
  await anna.window.__hetfogas.Store.refresh();

  const inviteCode = (await anna.callServer("GET", "/me")).body.household.inviteCode;
  const bela = await openApp(server, "bela@pelda.hu", { inviteCode });
  await until(() => bela.meals()[0].querySelector("h3").textContent.includes("1. változat"), "a pár ugyanazt a hetet látja");

  bela.button(bela.meals()[0], "Nem vált be").click();
  await bela.window.__hetfogas.Store.refresh();
  await anna.window.__hetfogas.Store.refresh();
  await until(() => anna.meals()[0].classList.contains("no"), "a visszajelzés átért");
  assert.deepEqual([...anna.errors, ...bela.errors], []);
  anna.close();
  bela.close();
});

test("web: csere, elkészítés és beállítások mentése a szerveren keresztül", async () => {
  const server = createServer();
  const app = await openApp(server, "anna@pelda.hu");
  app.button(app.meals()[0], "Másikat kérek").click();
  await until(() => app.meals()[0].querySelector("h3").textContent.startsWith("Csereétel"), "csere");

  app.button(app.meals()[1], "Elkészítés").click();
  await until(() => /Akkor jó, ha/.test(app.byId("sheet").textContent), "részletes útmutató");

  app.button(app.document.querySelector(".tabs"), "Beállítások").click();
  app.byId("s-ban").value = "gomba, máj";
  app.byId("save").click();
  await app.window.__hetfogas.Store.refresh();
  const stored = JSON.parse((await app.callServer("GET", "/state")).body.json);
  assert.equal(stored.settings.ban, "gomba, máj");
  assert.equal(stored.week.days[0].breakfast.name.startsWith("Csereétel"), true);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("web: elfogyott napi keretnél érthető üzenet jelenik meg, a gomb nem ragad be", async () => {
  const server = createServer({ limits: { aiPerHousehold: { max: 0, windowMs: 24 * 3600 * 1000 } } });
  const app = await openApp(server, "anna@pelda.hu");
  app.byId("gen").click();
  await until(() => /elfogyott a keret/.test(app.byId("status").textContent), "keretüzenet");
  assert.equal(app.byId("gen").disabled, false);
  app.close();
});

test("web: a kliens kódjában nincsenek promptok és Claude-képesség hívások", () => {
  assert.ok(!WEB_HTML.includes("Állíts össze egy heti étrendet"), "a prompt szövege csak a szerveren van");
  assert.ok(!WEB_HTML.includes("window.claude"));
  assert.ok(WEB_HTML.includes("/ai/"));
});
