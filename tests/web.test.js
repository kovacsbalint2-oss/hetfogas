/* Az önálló webalkalmazás kliense és szervere együtt: a webes build fut jsdomban, a fetch hívásai
   közvetlenül a szerver kéréskezelőjéhez mennek (memóriabeli adatbázis, utánzott nyelvi modell). */
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { webFiles } = require("../build.js");
const { createApp } = require("../server/app.js");
const { createRepo } = require("../server/repo.js");
const { createMemoryPool } = require("../server/dev.js");
const { createFakeLlm } = require("../server/fake-llm.js");
const { until } = require("./helpers.js");

// A webes kiadásban a szkript külön fájl; a jsdom nem tölt le erőforrást, ezért a teszthez visszaágyazzuk.
const WEB_FILES = webFiles();
const WEB_HTML = WEB_FILES["app/index.html"]
  .replace(/<link rel="stylesheet"[^>]*>/, "")
  .replace('<script src="/assets/app.js"></script>', () => `<script>${WEB_FILES["assets/app.js"]}</script>`);
const PASSWORD = "nagyon-titkos-jelszo";

function createServer(config = {}) {
  const llm = createFakeLlm();
  const app = createApp({ repo: createRepo(createMemoryPool()), llm, config: { secureCookies: false, counterSecret: "teszt-kulcs", ...config } });
  return { app, llm };
}

/* Egy bejelentkezett böngésző: a süti a "böngészőé", a fetch a szerver kezelőjét hívja. */
async function openApp(server, email, { inviteCode, storage = {} } = {}) {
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
      for (const [key, value] of Object.entries(storage)) window.localStorage.setItem(key, value); // ugyanaz a böngésző, korábbi mentéssel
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
    storage: () => Object.fromEntries(Object.keys(window.localStorage).map((key) => [key, window.localStorage.getItem(key)])),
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
  assert.match(app.byId("account-members").textContent, /anna@pelda\.hu/);
  assert.match(app.byId("list-note").textContent, /kimásolhatod/);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("web: új hét a szerveren keresztül készül, és a háztartás másik tagja is látja", async () => {
  const server = createServer();
  const anna = await openApp(server, "anna@pelda.hu");
  anna.byId("gen").click();
  await until(() => anna.meals()[0].querySelector("h3").textContent.includes("1. változat"), "új hét");
  assert.equal(server.llm.calls.filter((call) => call.prompt.includes("hétre 7 ételt")).length, 2, "egy új hét két párhuzamos kérés");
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

test("web: ugyanabban a böngészőben másik fiókkal belépve a korábbi háztartás mentése nem jelenik meg és nem írja felül az újat", async () => {
  const server = createServer();
  const partner = await openApp(server, "parom@pelda.hu");
  partner.byId("gen").click();
  await until(() => partner.meals()[0].querySelector("h3").textContent.includes("1. változat"), "a pár hete");
  await partner.window.__hetfogas.Store.refresh();
  const inviteCode = (await partner.callServer("GET", "/me")).body.household.inviteCode;

  // Anna előbb kód nélkül regisztrál (saját háztartás), hetet generál, majd ugyanabban a böngészőben
  // új fiókkal csatlakozik a párja háztartásához. A böngészőben ott maradt az első fiók mentése.
  const alone = await openApp(server, "anna@pelda.hu");
  alone.byId("gen").click();
  await until(() => alone.meals()[0].querySelector("h3").textContent.includes("2. változat"), "Anna saját hete");
  await alone.window.__hetfogas.Store.refresh();
  const leftover = alone.storage();
  assert.ok(leftover["menu-state"].includes("2. változat"));
  alone.close();

  const joined = await openApp(server, "anna2@pelda.hu", { inviteCode, storage: leftover });
  await until(() => joined.meals()[0].querySelector("h3").textContent.includes("1. változat"), "a pár hete jelenik meg");
  joined.button(joined.meals()[0], "Bevált").click();
  await joined.window.__hetfogas.Store.refresh();
  const shared = JSON.parse((await partner.callServer("GET", "/state")).body.json);
  assert.ok(shared.week.days[0].breakfast.name.includes("1. változat"), "a pár hete nem íródott felül");
  assert.equal(shared.week.days[0].breakfast.feedback, "ok", "az új tag módosítása a közös hétre került");
  assert.deepEqual([...partner.errors, ...joined.errors], []);
  partner.close();
  joined.close();
});

test("web: kijelentkezéskor a böngészős mentés törlődik", async () => {
  const server = createServer();
  const app = await openApp(server, "anna@pelda.hu");
  app.button(app.meals()[0], "Bevált").click();
  assert.ok(app.storage()["menu-state"]);
  await app.window.__hetfogas.Store.refresh(); // a függő mentés lefut; a valódi böngészőben a kijelentkezés utáni navigáció úgyis megszakítaná
  app.byId("logout").click();
  await until(() => !("menu-state" in app.storage()), "mentés törölve");
  assert.deepEqual(Object.keys(app.storage()), []);
  assert.equal((await app.callServer("GET", "/me")).status, 401);
  app.close();
});

test("web: jelszócsere és új meghívókód a beállításokból", async () => {
  const server = createServer();
  const app = await openApp(server, "anna@pelda.hu");
  const codeBefore = app.byId("account-invite").textContent;
  app.byId("rotate-invite").click();
  await until(() => /Új meghívókód készült/.test(app.byId("account-status").textContent), "új kód");
  assert.notEqual(app.byId("account-invite").textContent, codeBefore);

  app.byId("change-password").click();
  app.byId("current-password").value = "rossz-jelszo-123";
  app.byId("new-password").value = "meg-titkosabb-jelszo";
  app.byId("password-save").click();
  await until(() => /Hibás jelszó/.test(app.byId("account-status").textContent), "hibás jelszó");
  app.byId("current-password").value = PASSWORD;
  app.byId("password-save").click();
  await until(() => /megváltozott/.test(app.byId("account-status").textContent), "jelszó megváltozott");
  assert.equal(app.byId("password-form").hidden, true);
  app.close();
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
  await until(() => /elfogyott a generálási keret/.test(app.byId("status").textContent), "keretüzenet");
  assert.equal(app.byId("gen").disabled, false);
  app.close();
});

test("web: a kliens kódjában nincsenek promptok és Claude-képesség hívások", () => {
  assert.ok(!WEB_HTML.includes("Állíts össze egy heti étrendet"), "a prompt szövege csak a szerveren van");
  assert.ok(!WEB_HTML.includes("window.claude"));
  assert.ok(WEB_HTML.includes("/ai/"));
});

test("web: a kiadott oldalakban nincs beágyazott szkript és külső erőforrás, a tartalombiztonsági szabály ezt ki is kényszeríti", () => {
  const pages = Object.entries(WEB_FILES).filter(([name]) => name.endsWith(".html"));
  assert.equal(pages.length, 4);
  for (const [name, html] of pages) {
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), name + ": beágyazott szkript");
    assert.ok(!/\son[a-z]+\s*=\s*["']/.test(html), name + ": beágyazott eseménykezelő");
    assert.ok(!/(src|href)="https?:\/\/fonts\./.test(html), name + ": külső betűtípus");
    for (const [, src] of html.matchAll(/<script src="\/([^"]+)"/g)) assert.ok(WEB_FILES[src], name + ": hiányzó szkript " + src);
    for (const [, href] of html.matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)) assert.ok(WEB_FILES[href], name + ": hiányzó stíluslap " + href);
  }
  for (const [, file] of WEB_FILES["fonts/fonts.css"].matchAll(/url\(([^)]+)\)/g)) assert.ok(WEB_FILES["fonts/" + file], "hiányzó betűfájl " + file);

  const headers = Object.fromEntries(require("../vercel.json").headers[0].headers.map((header) => [header.key, header.value]));
  const policy = Object.fromEntries(headers["Content-Security-Policy"].split(";").map((part) => part.trim().split(/\s+(.*)/).slice(0, 2)));
  assert.equal(policy["script-src"], "'self'");
  assert.equal(policy["font-src"], "'self'");
  assert.equal(policy["connect-src"], "'self'");
  assert.ok(!headers["Content-Security-Policy"].includes("http"), "a szabály nem enged külső forrást");
});
