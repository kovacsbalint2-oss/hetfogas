/* Helyi futtatás fejlesztéshez: memóriabeli adatbázis, statikus fájlok a public/ mappából, API a /api alatt.
   Anthropic-kulcs nélkül utánzott modell válaszol (a mintahét egy változatát adja), így semmi nem kerül pénzbe.
   Használat: npm run dev */

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { newDb } = require("pg-mem");
const { createApp } = require("./app.js");
const { createRepo } = require("./repo.js");
const { createAnthropicLlm } = require("./llm.js");
const { createNodeHandler } = require("./node-adapter.js");
const { createFakeLlm } = require("./fake-llm.js");
const { writeAll } = require("../build.js");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const CONTENT_TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
// Ugyanazok a biztonsági fejlécek, mint élesben, hogy a tartalombiztonsági szabály hibái már helyben kiderüljenek.
const SECURITY_HEADERS = Object.fromEntries(require("../vercel.json").headers[0].headers.map((header) => [header.key, header.value]));

function createMemoryPool() {
  const db = newDb();
  db.public.none(fs.readFileSync(path.join(__dirname, "..", "db", "schema.sql"), "utf8"));
  const { Pool } = db.adapters.createPg();
  return new Pool();
}

function serveStatic(req, res) {
  let pathname = "/";
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    pathname = "/nincs-ilyen"; // értelmezhetetlen cím
  }
  const relative = pathname.endsWith("/") ? pathname + "index.html" : pathname;
  const file = path.join(PUBLIC_DIR, path.normalize(relative));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Nincs ilyen oldal.");
    return;
  }
  res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": CONTENT_TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}

function createDevServer() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const llm = apiKey
    ? createAnthropicLlm({ apiKey, models: { default: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5", quick: process.env.ANTHROPIC_MODEL_QUICK || "claude-haiku-5-5" } })
    : createFakeLlm();
  const app = createApp({ repo: createRepo(createMemoryPool()), llm, config: { secureCookies: false, counterSecret: crypto.randomBytes(32).toString("hex") } });
  const api = createNodeHandler(app); // helyben nincs proxy: a kliens címe a kapcsolat címe
  return http.createServer((req, res) => (req.url.startsWith("/api/") ? api(req, res) : serveStatic(req, res)));
}

if (require.main === module) {
  writeAll();
  createDevServer().listen(PORT, "127.0.0.1", () => {
    console.log(`Hétfogás fejlesztői szerver: http://localhost:${PORT}`);
    console.log(process.env.ANTHROPIC_API_KEY ? "A valódi nyelvi modell válaszol." : "Utánzott nyelvi modell válaszol (nincs ANTHROPIC_API_KEY).");
  });
}

module.exports = { createDevServer, createMemoryPool };
