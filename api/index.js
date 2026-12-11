/* Belépési pont a Vercelen: a vercel.json átírási szabálya minden /api/* kérést ide irányít. A kapcsolatkészlet és az alkalmazás
   a függvénypéldány élettartamára jön létre, a kérések között megmarad. */

const crypto = require("node:crypto");
const { Pool } = require("pg");
const { createApp } = require("../server/app.js");
const { createRepo } = require("../server/repo.js");
const { createAnthropicLlm } = require("../server/llm.js");
const { createNodeHandler } = require("../server/node-adapter.js");

const DAY_MS = 24 * 60 * 60 * 1000;

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Hiányzó környezeti változó: ${name}`);
  return value;
}

let handler;

function getHandler() {
  if (!handler) {
    const databaseUrl = requireEnv("DATABASE_URL");
    const pool = new Pool({ connectionString: databaseUrl, max: 3 });
    // Egy tétlen kapcsolat megszakadása kiszolgáló nélküli környezetben gyakori; kezelő nélkül leállítaná a folyamatot.
    pool.on("error", (error) => console.error("Adatbázis-kapcsolati hiba:", error.message));
    const llm = createAnthropicLlm({
      apiKey: requireEnv("ANTHROPIC_API_KEY"),
      models: {
        default: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        quick: process.env.ANTHROPIC_MODEL_QUICK || "claude-haiku-5-5",
      },
    });
    const limits = {};
    for (const [name, variable] of [["aiPerHousehold", "AI_DAILY_LIMIT"], ["aiGlobal", "AI_GLOBAL_DAILY_LIMIT"]]) {
      const max = Number(process.env[variable]);
      if (Number.isInteger(max) && max > 0) limits[name] = { max, windowMs: DAY_MS };
    }
    // A Vercel a saját proxyja mögött futtatja a függvényt, és ezt a fejlécet maga állítja be. Más tárhelyen állítsd át vagy hagyd üresen.
    const ipHeader = (process.env.TRUSTED_IP_HEADER ?? "x-forwarded-for").toLowerCase() || null;
    // A számlálókulcsok titkos kulcsa. Ha nincs külön megadva, az adatbázis címéből származtatjuk: az is titkos, és minden
    // függvénypéldányban ugyanaz, ami kell ahhoz, hogy a példányok ugyanazokat a számlálókat lássák.
    const counterSecret = process.env.COUNTER_SECRET || crypto.createHash("sha256").update("hetfogas-counters:" + databaseUrl).digest("hex");
    handler = createNodeHandler(createApp({ repo: createRepo(pool), llm, config: { limits, counterSecret } }), { ipHeader });
  }
  return handler;
}

module.exports = (req, res) => getHandler()(req, res);
