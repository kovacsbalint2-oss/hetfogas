/* Belépési pont a Vercelen: a vercel.json átírási szabálya minden /api/* kérést ide irányít. A kapcsolatkészlet és az alkalmazás
   a függvénypéldány élettartamára jön létre, a kérések között megmarad. */

const { Pool } = require("pg");
const { createApp } = require("../server/app.js");
const { createRepo } = require("../server/repo.js");
const { createAnthropicLlm } = require("../server/llm.js");
const { createNodeHandler } = require("../server/node-adapter.js");

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Hiányzó környezeti változó: ${name}`);
  return value;
}

let handler;

function getHandler() {
  if (!handler) {
    const pool = new Pool({ connectionString: requireEnv("DATABASE_URL"), max: 3 });
    const llm = createAnthropicLlm({
      apiKey: requireEnv("ANTHROPIC_API_KEY"),
      models: {
        default: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        quick: process.env.ANTHROPIC_MODEL_QUICK || "claude-haiku-5-5",
      },
    });
    const dailyAiLimit = Number(process.env.AI_DAILY_LIMIT);
    const config = Number.isInteger(dailyAiLimit) && dailyAiLimit > 0 ? { limits: { aiPerHousehold: { max: dailyAiLimit, windowMs: 24 * 60 * 60 * 1000 } } } : {};
    handler = createNodeHandler(createApp({ repo: createRepo(pool), llm, config }));
  }
  return handler;
}

module.exports = (req, res) => getHandler()(req, res);
