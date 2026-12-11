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
  minPasswordLength: 10,
  maxPasswordLength: 200,
  limits: {
    loginPerIp: { max: 20, windowMs: 15 * MINUTE_MS },
    loginPerEmail: { max: 10, windowMs: 15 * MINUTE_MS },
    registerPerIp: { max: 10, windowMs: HOUR_MS },
    stateWritesPerHousehold: { max: 3000, windowMs: DAY_MS },
    aiPerHousehold: { max: 40, windowMs: DAY_MS },
  },
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_PROBLEMS = 20;
const MAX_PROBLEM_LENGTH = 200;
const MEALS_PER_WEEK = DAYS_IN_WEEK * SLOTS.length;

class HttpError extends Error {
  constructor(status, code, message = "") {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

const json = (status, body, headers = {}) => ({ status, headers, body });
const noContent = (headers = {}) => ({ status: 204, headers, body: null });

function createApp({ repo, llm, now = () => Date.now(), config = {} }) {
  const settings = { ...DEFAULT_CONFIG, ...config, limits: { ...DEFAULT_CONFIG.limits, ...(config.limits || {}) } };
  // Ismeretlen címnél is elvégezzük a jelszóellenőrzés munkáját, hogy a válaszidő ne árulja el, létezik-e a fiók.
  const dummyHash = security.hashPassword("nem-letezo-fiok-" + security.newSessionToken());

  // ---------- segédek ----------

  function counterKey(name, subject, windowMs) {
    return `${name}:${subject}:${Math.floor(now() / windowMs)}`;
  }

  /* Egy esemény számolása; a kereten felül 429-es hibát dob. */
  async function countAgainstLimit(name, subject, errorCode = "rate-limited") {
    const limit = settings.limits[name];
    const count = await repo.incrementCounter(counterKey(name, subject, limit.windowMs), new Date(now() + 2 * limit.windowMs));
    if (count > limit.max) throw new HttpError(429, errorCode);
  }

  function requireText(value, code, maxLength) {
    if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new HttpError(400, code);
    return value;
  }

  function readEmail(body) {
    const email = requireText(body.email, "bad-email", MAX_EMAIL_LENGTH).trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) throw new HttpError(400, "bad-email");
    return email;
  }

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

  async function requireUser(request) {
    const token = security.readSessionToken(request.headers.cookie);
    const user = token ? await repo.findUserBySession(security.hashToken(token), new Date(now())) : null;
    if (!user) throw new HttpError(401, "signed-out");
    return user;
  }

  // ---------- fiók ----------

  async function register(request) {
    const body = request.body;
    const email = readEmail(body);
    if (typeof body.password !== "string" || body.password.length < settings.minPasswordLength || body.password.length > settings.maxPasswordLength) {
      throw new HttpError(400, "bad-password");
    }
    if (body.acceptedPrivacy !== true) throw new HttpError(400, "privacy-not-accepted");
    const inviteCode = typeof body.inviteCode === "string" && body.inviteCode.trim() ? body.inviteCode.trim().toUpperCase().slice(0, 32) : null;
    await countAgainstLimit("registerPerIp", request.ip);

    const passwordHash = await security.hashPassword(body.password);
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
    const password = requireText(request.body.password, "bad-credentials", settings.maxPasswordLength);
    await countAgainstLimit("loginPerIp", request.ip);
    await countAgainstLimit("loginPerEmail", email);

    const user = await repo.findUserByEmail(email);
    const passwordMatches = await security.verifyPassword(password, user ? user.passwordHash : await dummyHash);
    if (!user || !passwordMatches) throw new HttpError(401, "bad-credentials");
    await repo.deleteExpired(new Date(now()));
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
    const limit = settings.limits.aiPerHousehold;
    const used = await repo.readCounter(counterKey("aiPerHousehold", user.householdId, limit.windowMs));
    return json(200, { email: user.email, household: { inviteCode: household.inviteCode, members: household.members }, quota: { used: Math.min(used, limit.max), limit: limit.max } });
  }

  async function deleteAccount(request) {
    const user = await requireUser(request);
    const password = requireText(request.body.password, "wrong-password", settings.maxPasswordLength);
    if (!(await security.verifyPassword(password, user.passwordHash))) throw new HttpError(403, "wrong-password");
    await repo.deleteUser(user);
    return noContent(clearedSessionHeaders());
  }

  // ---------- a háztartás állapota ----------

  async function readState(request) {
    const user = await requireUser(request);
    const household = await repo.getHousehold(user.householdId);
    return json(200, { json: household.stateJson });
  }

  /* Az állapotot ellenőrizve és normalizálva tároljuk: ami nem érvényes, nem kerül az adatbázisba. */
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
    await countAgainstLimit("stateWritesPerHousehold", user.householdId);
    await repo.saveState(user.householdId, JSON.stringify(parsed), new Date(now()));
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

  /* Szándékonként a prompt és a modellszint. A prompt mindig itt, a szerveren készül ellenőrzött bemenetből:
     a kliens nem küldhet tetszőleges szöveget a modellnek. */
  const INTENTS = {
    week: (body) => ({ prompt: Prompts.week(requireState(body), readProblems(body.problems)) }),
    swap: (body) => {
      if (!Number.isInteger(body.dayIndex) || body.dayIndex < 0 || body.dayIndex >= DAYS_IN_WEEK || !SLOTS.includes(body.slot)) throw new HttpError(400, "bad-input");
      return { prompt: Prompts.swap(requireState(body), body.dayIndex, body.slot, readProblems([body.problem || ""])[0]) };
    },
    steps: (body) => ({ prompt: Prompts.steps(requireMeal(body.meal)), tier: "quick" }),
    guide: (body) => ({ prompt: Prompts.guide(requireMeal(body.meal), Domain.parseSettings(body.settings)) }),
    nutrition: (body) => {
      if (!Array.isArray(body.meals) || !body.meals.length || body.meals.length > MEALS_PER_WEEK) throw new HttpError(400, "bad-input");
      return { prompt: Prompts.nutrition(body.meals.map(requireMeal), Domain.parseSettings(body.settings)), tier: "quick" };
    },
  };

  async function askModel(request, intent) {
    const user = await requireUser(request);
    if (!Object.hasOwn(INTENTS, intent)) throw new HttpError(404, "not-found");
    const { prompt, tier } = INTENTS[intent](request.body);
    await countAgainstLimit("aiPerHousehold", user.householdId, "quota");
    try {
      return json(200, { result: await llm.askJson(prompt, tier) });
    } catch (error) {
      if (error instanceof LlmError) throw new HttpError(502, "llm-failed");
      throw error;
    }
  }

  // ---------- útválasztás ----------

  const ROUTES = {
    "POST /auth/register": register,
    "POST /auth/login": login,
    "POST /auth/logout": logout,
    "GET /me": me,
    "DELETE /account": deleteAccount,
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
      console.error("Váratlan szerverhiba:", error);
      return json(500, { error: "server-error" }, baseHeaders);
    }
  }

  return { handle };
}

module.exports = { DEFAULT_CONFIG, createApp };
