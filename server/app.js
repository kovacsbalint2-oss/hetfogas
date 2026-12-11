/* Az önálló webalkalmazás szervere: kérésből választ készít, keretrendszer nélkül.
   Nem tud HTTP-ről és adatbázis-meghajtóról: a tárolót (`repo`), a nyelvi modellt (`llm`) és az órát kívülről kapja,
   ezért teljes egészében tesztelhető. */

const { Domain, Prompts, SLOTS, DAYS_IN_WEEK } = require("./shared.js");
const { RepoError } = require("./repo.js");
const { LlmError } = require("./llm.js");
const security = require("./security.js");

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const DEFAULT_CONFIG = {
  secureCookies: true,
  sessionDays: 30,
  maxStateBytes: 200 * 1024,
  maxClockSkewMs: 5 * MINUTE_MS,
  minPasswordLength: 10,
  maxPasswordLength: 200,
  limits: {
    loginPerIp: { max: 50, windowMs: 15 * MINUTE_MS },
    // Csak a sikertelen kísérletek számítanak. A szoros korlát címre ÉS IP-re szól, hogy más ne tudja kizárni a fiók gazdáját;
    // a csak címre szóló magas plafon az elosztott találgatást fogja meg.
    loginFailuresPerEmailAndIp: { max: 10, windowMs: 15 * MINUTE_MS },
    loginFailuresPerEmail: { max: 100, windowMs: 15 * MINUTE_MS },
    registerPerIp: { max: 10, windowMs: HOUR_MS },
    passwordChecksPerUser: { max: 10, windowMs: 15 * MINUTE_MS },
    stateWritesPerHousehold: { max: 3000, windowMs: DAY_MS },
    aiPerHousehold: { max: 40, windowMs: DAY_MS },
    aiPerIp: { max: 120, windowMs: DAY_MS },
    aiGlobal: { max: 2000, windowMs: DAY_MS }, // az egész szolgáltatás napi plafonja: a költség felső korlátja
  },
};

const EMAIL_PATTERN = /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u;
const MAX_EMAIL_LENGTH = 254;
const MAX_PROBLEMS = 20;
const MAX_PROBLEM_LENGTH = 200;
const MEALS_PER_WEEK = DAYS_IN_WEEK * SLOTS.length;

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const json = (status, body, headers = {}) => ({ status, headers, body });
const noContent = (headers = {}) => ({ status: 204, headers, body: null });

function createApp({ repo, llm, now = () => Date.now(), config = {}, log = console.error }) {
  const settings = { ...DEFAULT_CONFIG, ...config, limits: { ...DEFAULT_CONFIG.limits, ...(config.limits || {}) } };
  if (!settings.counterSecret) throw new Error("A counterSecret beállítás kötelező (a számlálókulcsok titkos kulcsa).");
  // Ismeretlen címnél is elvégezzük a jelszóellenőrzés munkáját, hogy a válaszidő ne árulja el, létezik-e a fiók.
  // Lustán készül, hogy egy esetleges hiba ne kezeletlen ígéretként jelenjen meg induláskor.
  let dummyHash = null;
  const getDummyHash = () => (dummyHash ||= security.hashPassword("nem-letezo-fiok-" + security.newSessionToken()));

  // ---------- korlátozás ----------

  function counterKey(name, subject) {
    const limit = settings.limits[name];
    return `${name}:${security.fingerprint(subject, settings.counterSecret)}:${Math.floor(now() / limit.windowMs)}`;
  }

  async function countEvent(name, subject) {
    const limit = settings.limits[name];
    return repo.incrementCounter(counterKey(name, subject), new Date(now() + 2 * limit.windowMs));
  }

  /* Egy esemény számolása; a kereten felül 429-es hibát dob. */
  async function countAgainstLimit(name, subject, errorCode = "rate-limited") {
    if ((await countEvent(name, subject)) > settings.limits[name].max) throw new HttpError(429, errorCode);
  }

  /* Ellenőrzés számolás nélkül: akkor használjuk, amikor csak a sikertelen kísérlet számít. */
  async function requireBelowLimit(name, subject) {
    if ((await repo.readCounter(counterKey(name, subject))) >= settings.limits[name].max) throw new HttpError(429, "rate-limited");
  }

  // ---------- bemenet ----------

  function requireText(value, code, maxLength) {
    if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new HttpError(400, code);
    return value;
  }

  function readEmail(body) {
    const email = requireText(body.email, "bad-email", MAX_EMAIL_LENGTH).normalize("NFC").trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) throw new HttpError(400, "bad-email");
    return email;
  }

  /* Új jelszó ellenőrzése. A jelszavakat egységes Unicode-alakra hozzuk, hogy az ékezetes betűk minden eszközről ugyanazt jelentsék. */
  function readNewPassword(value) {
    if (typeof value !== "string") throw new HttpError(400, "bad-password");
    const password = value.normalize("NFC");
    if (password.length < settings.minPasswordLength || password.length > settings.maxPasswordLength) throw new HttpError(400, "bad-password");
    return password;
  }

  const readPassword = (value, code) => requireText(value, code, settings.maxPasswordLength).normalize("NFC");

  // ---------- munkamenet ----------

  function sessionHeaders(token) {
    return { "Set-Cookie": security.sessionCookie(token, settings.sessionDays * 24 * 3600, settings.secureCookies) };
  }

  function clearedSessionHeaders() {
    return { "Set-Cookie": security.sessionCookie("", 0, settings.secureCookies) };
  }

  async function startSession(user) {
    const token = security.newSessionToken();
    await repo.createSession({ userId: user.id, tokenHash: security.hashToken(token), expiresAt: new Date(now() + settings.sessionDays * DAY_MS) });
    return sessionHeaders(token);
  }

  async function requireSession(request) {
    const token = security.readSessionToken(request.headers.cookie);
    const tokenHash = token ? security.hashToken(token) : null;
    const user = tokenHash ? await repo.findUserBySession(tokenHash, new Date(now())) : null;
    if (!user) throw new HttpError(401, "signed-out");
    return { user, tokenHash };
  }

  const requireUser = async (request) => (await requireSession(request)).user;

  /* A bejelentkezett felhasználó jelszavának ellenőrzése érzékeny művelet előtt, korlátozott számú próbával. */
  async function confirmPassword(user, value) {
    const password = readPassword(value, "wrong-password");
    await countAgainstLimit("passwordChecksPerUser", user.id);
    if (!(await security.verifyPassword(password, user.passwordHash))) throw new HttpError(403, "wrong-password");
  }

  // ---------- fiók ----------

  async function register(request) {
    const body = request.body;
    const email = readEmail(body);
    const password = readNewPassword(body.password);
    if (body.acceptedPrivacy !== true) throw new HttpError(400, "privacy-not-accepted");
    const inviteCode = typeof body.inviteCode === "string" && body.inviteCode.trim() ? body.inviteCode.trim().toUpperCase().slice(0, 32) : null;
    await countAgainstLimit("registerPerIp", request.ip);

    const passwordHash = await security.hashPassword(password);
    let user;
    try {
      user = await repo.createUser({ email, passwordHash, inviteCode, newInviteCode: security.newInviteCode(), now: new Date(now()) });
    } catch (error) {
      if (!(error instanceof RepoError)) throw error;
      throw new HttpError(error.code === "bad-invite" ? 400 : 409, error.code);
    }
    return json(201, { email: user.email }, await startSession(user));
  }

  async function login(request) {
    const email = readEmail(request.body);
    const password = readPassword(request.body.password, "bad-credentials");
    const emailAndIp = `${email}|${request.ip}`;
    await countAgainstLimit("loginPerIp", request.ip);
    await requireBelowLimit("loginFailuresPerEmailAndIp", emailAndIp);
    await requireBelowLimit("loginFailuresPerEmail", email);
    await repo.deleteExpired(new Date(now()));

    const user = await repo.findUserByEmail(email);
    const passwordMatches = await security.verifyPassword(password, user ? user.passwordHash : await getDummyHash());
    if (!user || !passwordMatches) {
      await countEvent("loginFailuresPerEmailAndIp", emailAndIp);
      await countEvent("loginFailuresPerEmail", email);
      throw new HttpError(401, "bad-credentials");
    }
    return json(200, { email: user.email }, await startSession(user));
  }

  async function logout(request) {
    const token = security.readSessionToken(request.headers.cookie);
    if (token) await repo.deleteSession(security.hashToken(token));
    return noContent(clearedSessionHeaders());
  }

  async function me(request) {
    const user = await requireUser(request);
    const household = await repo.getHousehold(user.householdId);
    if (!household) throw new HttpError(401, "signed-out");
    const limit = settings.limits.aiPerHousehold;
    const used = await repo.readCounter(counterKey("aiPerHousehold", user.householdId));
    return json(200, {
      email: user.email,
      household: { id: household.id, inviteCode: household.inviteCode, memberEmails: household.memberEmails },
      quota: { used: Math.min(used, limit.max), limit: limit.max },
    });
  }

  /* Jelszócsere: a jelenlegi munkamenet megmarad, a felhasználó minden más eszközén megszűnik a bejelentkezés. */
  async function changePassword(request) {
    const { user, tokenHash } = await requireSession(request);
    const newPassword = readNewPassword(request.body.newPassword);
    await confirmPassword(user, request.body.currentPassword);
    await repo.changePassword(user.id, await security.hashPassword(newPassword), tokenHash);
    return noContent();
  }

  /* Új meghívókód: a régi azonnal érvénytelen. A már csatlakozott tagokat nem érinti. */
  async function rotateInviteCode(request) {
    const user = await requireUser(request);
    const inviteCode = security.newInviteCode();
    await repo.setInviteCode(user.householdId, inviteCode);
    return json(200, { inviteCode });
  }

  async function deleteAccount(request) {
    const user = await requireUser(request);
    await confirmPassword(user, request.body.password);
    await repo.deleteUser(user);
    return noContent(clearedSessionHeaders());
  }

  // ---------- a háztartás állapota ----------

  async function readState(request) {
    const user = await requireUser(request);
    const household = await repo.getHousehold(user.householdId);
    return json(200, { json: household ? household.stateJson : null });
  }

  /* Az állapotot ellenőrizve és normalizálva tároljuk: ami nem érvényes, nem kerül az adatbázisba.
     Az időbélyeget a szerver órájához kötjük, mert egy jövőbeli érték a háztartás minden eszközén megakasztaná a mentést. */
  async function writeState(request) {
    const user = await requireUser(request);
    const text = request.body.json;
    if (typeof text !== "string" || Buffer.byteLength(text) > settings.maxStateBytes) throw new HttpError(413, "state-too-large");
    let parsed;
    try {
      parsed = Domain.parseState(JSON.parse(text));
    } catch {
      parsed = null;
    }
    if (!parsed) throw new HttpError(422, "bad-state");
    parsed.updatedAt = Math.min(parsed.updatedAt, now() + settings.maxClockSkewMs);
    const stored = JSON.stringify(parsed);
    if (Buffer.byteLength(stored) > settings.maxStateBytes) throw new HttpError(413, "state-too-large");
    await countAgainstLimit("stateWritesPerHousehold", user.householdId);
    await repo.saveState(user.householdId, stored, new Date(now()));
    return noContent();
  }

  // ---------- nyelvi modell ----------

  function requireState(body) {
    const state = Domain.parseState(body.state);
    if (!state) throw new HttpError(400, "bad-input");
    return state;
  }

  function requireMeal(raw) {
    const meal = Domain.parseMeal(raw);
    if (!meal) throw new HttpError(400, "bad-input");
    return meal;
  }

  function readProblems(raw) {
    return (Array.isArray(raw) ? raw : []).slice(0, MAX_PROBLEMS).map((problem) => String(problem).slice(0, MAX_PROBLEM_LENGTH));
  }

  /* A tápértékválaszból csak az érvényes, létező ételre mutató tételek maradnak. */
  function nutritionAnswer(raw, mealCount) {
    const answer = [];
    for (const entry of Domain.firstArrayIn(raw)) {
      if (!entry || !Domain.isIndex(entry.index) || entry.index >= mealCount) continue;
      const nutrition = Domain.parseNutrition(entry);
      if (nutrition) answer.push({ index: entry.index, ...nutrition });
    }
    return answer;
  }

  const mealsIn = (raw) => (Array.isArray(raw) ? raw : raw && Array.isArray(raw.meals) ? raw.meals : []);

  /* Szándékonként: a promptok (ellenőrzött bemenetből, mindig a szerveren; több prompt párhuzamosan fut),
     a modellszint, a válaszok hosszkorlátja, és a válaszok ellenőrzése. A kliens nem küldhet tetszőleges szöveget a modellnek, és csak az adott szándéknak
     megfelelő, normalizált adatot kapja vissza, így a végpont nem használható általános modell-átjáróként. */
  const INTENTS = {
    // A hét két fele (reggelik, vacsorák) külön kérésben, párhuzamosan készül, hogy a válasz beleférjen az időkorlátba.
    week: (body) => {
      const state = requireState(body);
      const problems = readProblems(body.problems);
      return {
        prompts: SLOTS.map((slot) => Prompts.weekPart(state, slot, problems)),
        maxTokens: 4500,
        shape: (answers) => {
          const meals = answers.map(mealsIn);
          const days = Array.from({ length: DAYS_IN_WEEK }, (_, day) => Object.fromEntries(SLOTS.map((slot, part) => [slot, meals[part][day]])));
          const week = Domain.parseWeek({ sample: false, createdAt: now(), days });
          return week ? { days: week.days } : null;
        },
      };
    },
    swap: (body) => {
      if (!Number.isInteger(body.dayIndex) || body.dayIndex < 0 || body.dayIndex >= DAYS_IN_WEEK || !SLOTS.includes(body.slot)) throw new HttpError(400, "bad-input");
      return {
        prompts: [Prompts.swap(requireState(body), body.dayIndex, body.slot, readProblems([body.problem || ""])[0])],
        maxTokens: 1500,
        shape: ([raw]) => Domain.parseMeal(raw),
      };
    },
    steps: (body) => ({
      prompts: [Prompts.steps(requireMeal(body.meal))],
      tier: "quick",
      maxTokens: 800,
      shape: ([raw]) => ({ steps: Domain.parseSteps(raw) || [] }),
    }),
    guide: (body) => ({
      prompts: [Prompts.guide(requireMeal(body.meal), Domain.parseSettings(body.settings))],
      maxTokens: 2500,
      shape: ([raw]) => ({ steps: Domain.parseGuide(raw) || [] }),
    }),
    nutrition: (body) => {
      if (!Array.isArray(body.meals) || !body.meals.length || body.meals.length > MEALS_PER_WEEK) throw new HttpError(400, "bad-input");
      const meals = body.meals.map(requireMeal);
      return {
        prompts: [Prompts.nutrition(meals, Domain.parseSettings(body.settings))],
        tier: "quick",
        maxTokens: 1500,
        shape: ([raw]) => nutritionAnswer(raw, meals.length),
      };
    },
  };

  async function askModel(request, intentName) {
    const user = await requireUser(request);
    if (!Object.hasOwn(INTENTS, intentName)) throw new HttpError(404, "not-found");
    const intent = INTENTS[intentName](request.body);
    await countAgainstLimit("aiPerHousehold", user.householdId, "quota");
    await countAgainstLimit("aiPerIp", request.ip, "quota");
    await countAgainstLimit("aiGlobal", "all", "quota");
    try {
      const answers = await Promise.all(intent.prompts.map((prompt) => llm.askJson(prompt, { tier: intent.tier, maxTokens: intent.maxTokens })));
      return json(200, { result: intent.shape(answers) });
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      log("Nyelvimodell-hiba:", error.message); // üzemeltetői jelzés (rossz kulcs, ismeretlen modell, időtúllépés); személyes adat nincs benne
      throw new HttpError(502, "llm-failed");
    }
  }

  // ---------- útválasztás ----------

  const ROUTES = {
    "POST /auth/register": register,
    "POST /auth/login": login,
    "POST /auth/logout": logout,
    "GET /me": me,
    "POST /account/password": changePassword,
    "DELETE /account": deleteAccount,
    "POST /household/invite": rotateInviteCode,
    "GET /state": readState,
    "PUT /state": writeState,
  };

  function route(request) {
    const handler = ROUTES[`${request.method} ${request.path}`];
    if (handler) return handler(request);
    const ai = request.method === "POST" ? request.path.match(/^\/ai\/([a-z]+)$/) : null;
    if (ai) return askModel(request, ai[1]);
    throw new HttpError(404, "not-found");
  }

  /* Módosító kérést csak a saját oldalunk küldhet: az egyedi fejlécet más webhely nem tudja beállítani (nincs CORS-engedély). */
  function checkOrigin(request) {
    if (request.method === "GET") return;
    const isJson = String(request.headers["content-type"] || "").startsWith("application/json");
    if (request.headers["x-hetfogas"] !== "1" || !isJson) throw new HttpError(403, "forbidden");
    if (!request.body || typeof request.body !== "object" || Array.isArray(request.body)) throw new HttpError(400, "bad-input");
  }

  async function handle(request) {
    const baseHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    try {
      checkOrigin(request);
      const response = await route(request);
      return { ...response, headers: { ...baseHeaders, ...response.headers } };
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, { error: error.code }, baseHeaders);
      log("Váratlan szerverhiba:", error && error.message ? error.message : error);
      return json(500, { error: "server-error" }, baseHeaders);
    }
  }

  return { handle };
}

module.exports = { DEFAULT_CONFIG, createApp };
