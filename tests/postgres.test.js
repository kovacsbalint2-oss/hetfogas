/* A szerver valódi PostgreSQL-en. Csak akkor fut, ha a TEST_DATABASE_URL meg van adva (a CI-ban egy eldobható adatbázis);
   a többi teszt memóriabeli utánzaton fut, ami a zárolást és a párhuzamosságot nem igazolja.
   FIGYELEM: a megadott adatbázis tábláit kiüríti, éles adatbázis címét soha ne add meg. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createApp } = require("../server/app.js");
const { MAX_HOUSEHOLD_MEMBERS, createRepo } = require("../server/repo.js");
const { createFakeLlm } = require("../server/fake-llm.js");
const { loadDomain } = require("./helpers.js");

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const PASSWORD = "nagyon-titkos-jelszo";
const { Domain } = loadDomain();

test("valódi PostgreSQL", { skip: DATABASE_URL ? false : "nincs TEST_DATABASE_URL" }, async (suite) => {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString: DATABASE_URL, max: 10 });
  const repo = createRepo(pool);
  const app = createApp({ repo, llm: createFakeLlm(), config: { secureCookies: true, counterSecret: "teszt-kulcs" }, log: () => {} });
  const schema = fs.readFileSync(path.join(__dirname, "..", "db", "schema.sql"), "utf8");

  let nextIp = 1;
  function browser() {
    let cookie = "";
    const ip = "203.0.113." + nextIp++;
    const call = async (method, route, body) => {
      const response = await app.handle({ method, path: route, headers: { "content-type": "application/json", "x-hetfogas": "1", ...(cookie ? { cookie } : {}) }, body, ip });
      const setCookie = response.headers["Set-Cookie"];
      if (setCookie) cookie = setCookie.split(";")[0].endsWith("=") ? "" : setCookie.split(";")[0];
      return response;
    };
    return { call, register: (email, inviteCode) => call("POST", "/auth/register", { email, password: PASSWORD, acceptedPrivacy: true, inviteCode }) };
  }

  suite.before(async () => {
    await pool.query(schema);
    await pool.query(schema); // a séma újrafuttatható
  });
  suite.beforeEach(() => pool.query("TRUNCATE sessions, users, households, usage_counters CASCADE"));
  suite.after(() => pool.end());

  await suite.test("regisztráció, belépés, állapot mentése és visszaolvasása", async () => {
    const anna = browser();
    assert.equal((await anna.register("anna@pelda.hu")).status, 201);
    assert.equal((await browser().register("anna@pelda.hu")).status, 409);
    const state = Domain.defaultState();
    assert.equal((await anna.call("PUT", "/state", { json: JSON.stringify(state) })).status, 204);
    const stored = JSON.parse((await anna.call("GET", "/state")).body.json);
    assert.equal(stored.week.days.length, 7);
    const elsewhere = browser();
    assert.equal((await elsewhere.call("POST", "/auth/login", { email: "anna@pelda.hu", password: PASSWORD })).status, 200);
    assert.equal((await elsewhere.call("POST", "/auth/login", { email: "anna@pelda.hu", password: "rossz-jelszo-123" })).status, 401);
  });

  await suite.test("egyidejű csatlakozásnál a háztartás nem lépi túl a létszámkorlátot", async () => {
    const owner = browser();
    await owner.register("gazda@pelda.hu");
    const inviteCode = (await owner.call("GET", "/me")).body.household.inviteCode;
    const attempts = await Promise.all(Array.from({ length: MAX_HOUSEHOLD_MEMBERS + 4 }, (_, index) => browser().register(`tag${index}@pelda.hu`, inviteCode)));
    const statuses = attempts.map((response) => response.status);
    assert.equal(statuses.filter((status) => status === 201).length, MAX_HOUSEHOLD_MEMBERS - 1);
    assert.ok(attempts.filter((response) => response.status !== 201).every((response) => response.body.error === "household-full"), JSON.stringify(statuses));
    assert.equal((await owner.call("GET", "/me")).body.household.memberEmails.length, MAX_HOUSEHOLD_MEMBERS);
  });

  await suite.test("egyidejű regisztráció ugyanazzal a címmel: pontosan egy sikerül", async () => {
    const statuses = (await Promise.all(Array.from({ length: 6 }, () => browser().register("ugyanaz@pelda.hu")))).map((response) => response.status).sort();
    assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409]);
  });

  await suite.test("a számláló párhuzamos növelésnél is pontos, és a lejárt sorok törlődnek", async () => {
    const later = new Date(Date.now() + 60000);
    const values = await Promise.all(Array.from({ length: 40 }, () => repo.incrementCounter("teszt:kulcs", later)));
    assert.deepEqual([...values].sort((a, b) => a - b), Array.from({ length: 40 }, (_, index) => index + 1));
    assert.equal(await repo.readCounter("teszt:kulcs"), 40);
    await repo.deleteExpired(new Date(Date.now() + 120000));
    assert.equal(await repo.readCounter("teszt:kulcs"), 0);
  });

  await suite.test("a napi keret a modellhívásoknál párhuzamos kéréseknél sem léphető túl", async () => {
    const limited = createApp({ repo, llm: createFakeLlm(), config: { secureCookies: true, counterSecret: "teszt-kulcs", limits: { aiPerHousehold: { max: 5, windowMs: 24 * 3600 * 1000 } } }, log: () => {} });
    const anna = browser();
    await anna.register("anna@pelda.hu");
    const cookie = (await anna.call("POST", "/auth/login", { email: "anna@pelda.hu", password: PASSWORD })).headers["Set-Cookie"].split(";")[0];
    const meal = Domain.defaultState().week.days[0].dinner;
    const responses = await Promise.all(Array.from({ length: 12 }, () => limited.handle({ method: "POST", path: "/ai/steps", headers: { "content-type": "application/json", "x-hetfogas": "1", cookie }, body: { meal }, ip: "203.0.113.250" })));
    assert.equal(responses.filter((response) => response.status === 200).length, 5);
    assert.equal(responses.filter((response) => response.status === 429).length, 7);
  });

  await suite.test("jelszócsere a többi munkamenetet megszünteti; fióktörlésnél az üres háztartás is törlődik", async () => {
    const laptop = browser();
    await laptop.register("anna@pelda.hu");
    const phone = browser();
    await phone.call("POST", "/auth/login", { email: "anna@pelda.hu", password: PASSWORD });
    assert.equal((await laptop.call("POST", "/account/password", { currentPassword: PASSWORD, newPassword: "meg-titkosabb-jelszo" })).status, 204);
    assert.equal((await phone.call("GET", "/me")).status, 401);
    assert.equal((await laptop.call("GET", "/me")).status, 200);
    assert.equal((await laptop.call("DELETE", "/account", { password: "meg-titkosabb-jelszo" })).status, 204);
    for (const table of ["users", "households", "sessions"]) assert.equal(Number((await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n), 0, table);
  });
});
