/* A HTTP-illesztő tesztjei valódi kérésekkel a saját gépen: útvonal, törzsméret, kliens címe. */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createApp } = require("../server/app.js");
const { createRepo } = require("../server/repo.js");
const { createMemoryPool } = require("../server/dev.js");
const { createFakeLlm } = require("../server/fake-llm.js");
const { MAX_BODY_BYTES, createNodeHandler } = require("../server/node-adapter.js");

const HEADERS = { "content-type": "application/json", "x-hetfogas": "1" };

async function withServer(options, run) {
  const { config = {}, adapter = {}, wrap = (handler) => handler } = options;
  const app = createApp({ repo: createRepo(createMemoryPool()), llm: createFakeLlm(), config: { secureCookies: false, counterSecret: "teszt-kulcs", ...config }, log: () => {} });
  const server = http.createServer(wrap(createNodeHandler(app, adapter)));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const badLogin = (base, extraHeaders = {}) =>
  fetch(base + "/api/auth/login", { method: "POST", headers: { ...HEADERS, ...extraHeaders }, body: JSON.stringify({ email: "anna@pelda.hu", password: "rossz-jelszo-123" }) });

test("http: útvonalak, hibás JSON és értelmezhetetlen cím", async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(base + "/api/me")).status, 401);
    assert.equal((await fetch(base + "/api/nincs")).status, 404);
    const register = await fetch(base + "/api/auth/register", { method: "POST", headers: HEADERS, body: JSON.stringify({ email: "anna@pelda.hu", password: "nagyon-titkos-jelszo", acceptedPrivacy: true }) });
    assert.equal(register.status, 201);
    assert.match(register.headers.get("content-type"), /application\/json/);
    assert.ok(!register.headers.get("set-cookie").includes("Secure"), "helyi futtatásnál nincs Secure jelző");

    assert.equal((await fetch(base + "/api/auth/login", { method: "POST", headers: HEADERS, body: "{nem json" })).status, 400);
    assert.equal((await fetch(base + "/api/auth/login", { method: "POST", headers: HEADERS })).status, 400, "üres törzs");
    assert.equal((await fetch(base + "//")).status, 400, "értelmezhetetlen cím nem akasztja meg a kérést");
    assert.equal((await fetch(base + "/api/index?hf_route=me")).status, 401, "a tárhely átírási szabálya szerinti útvonal");
    assert.equal((await fetch(base + "/api/index?hf_route=auth/login", { method: "POST", headers: HEADERS, body: JSON.stringify({ email: "x@y.hu", password: "rossz-jelszo-123" }) })).status, 401);
  });
});

test("http: túl nagy törzsre 413 a válasz, a kapcsolat megszakítása nélkül", async () => {
  await withServer({}, async (base) => {
    const big = JSON.stringify({ json: "x".repeat(MAX_BODY_BYTES + 10) });
    const declared = await fetch(base + "/api/state", { method: "PUT", headers: HEADERS, body: big });
    assert.equal(declared.status, 413);

    // Hossz megadása nélkül, darabolva küldött törzs.
    const streamed = await fetch(base + "/api/state", {
      method: "PUT",
      headers: HEADERS,
      duplex: "half",
      body: new ReadableStream({
        start(controller) {
          for (let part = 0; part < 6; part += 1) controller.enqueue(new TextEncoder().encode("x".repeat(64 * 1024)));
          controller.close();
        },
      }),
    });
    assert.equal(streamed.status, 413);
  });
});

test("http: a futtatókörnyezet által előre értelmezett törzsre is érvényes a méretkorlát", async () => {
  const preParse = (handler) => (req, res) => {
    req.body = { json: "x".repeat(MAX_BODY_BYTES + 10) };
    handler(req, res);
  };
  await withServer({ wrap: preParse }, async (base) => {
    assert.equal((await fetch(base + "/api/state", { method: "PUT", headers: HEADERS, body: "{}" })).status, 413);
  });
  const throwingBody = (handler) => (req, res) => {
    Object.defineProperty(req, "body", { get() { throw new Error("Invalid JSON"); } });
    handler(req, res);
  };
  await withServer({ wrap: throwingBody }, async (base) => {
    assert.equal((await fetch(base + "/api/auth/login", { method: "POST", headers: HEADERS, body: "{" })).status, 400);
  });
});

test("http: a kliens címét csak a megnevezett proxyfejlécből fogadja el", async () => {
  const limits = { loginPerIp: { max: 3, windowMs: 15 * 60 * 1000 } };

  // Proxy nélkül a fejléc hamisítható, ezért nem számít: a korlát a kapcsolat címére szól.
  await withServer({ config: { limits } }, async (base) => {
    const statuses = [];
    for (let attempt = 0; attempt < 5; attempt += 1) statuses.push((await badLogin(base, { "x-forwarded-for": "10.0.0." + attempt })).status);
    assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
  });

  // Megbízható proxy mögött a megnevezett fejléc adja a címet.
  await withServer({ config: { limits }, adapter: { ipHeader: "x-forwarded-for" } }, async (base) => {
    const sameClient = [];
    for (let attempt = 0; attempt < 4; attempt += 1) sameClient.push((await badLogin(base, { "x-forwarded-for": "10.0.0.1, 172.16.0.1" })).status);
    assert.deepEqual(sameClient, [401, 401, 401, 429]);
    assert.equal((await badLogin(base, { "x-forwarded-for": "10.0.0.2" })).status, 401, "másik kliens külön keretet kap");
  });
});
