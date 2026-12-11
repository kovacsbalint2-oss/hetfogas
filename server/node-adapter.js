/* Illesztés a Node HTTP-kérései és az alkalmazás között: törzs beolvasása méretkorláttal, válasz kiírása. */

const MAX_BODY_BYTES = 256 * 1024;
const API_PREFIX = "/api";
const ROUTE_PARAM = "hf_route"; // a tárhely átírási szabálya ebben adja át az eredeti útvonalat

function readBody(req) {
  return new Promise((resolve, reject) => {
    try {
      // A futtatókörnyezet (például a Vercel) már értelmezhette a törzset; érvénytelen JSON-nál a lekérdezése hibát dob.
      if (req.body !== undefined) return resolve(req.body);
    } catch {
      return resolve(null);
    }
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("túl nagy kérés"), { tooLarge: true }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve(null); // érvénytelen JSON: az alkalmazás hibás bemenetként kezeli
      }
    });
    req.on("error", reject);
  });
}

/* A kliens címe. Megbízható proxy (Vercel) mögött az X-Forwarded-For első eleme a valódi cím. */
function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || (req.socket && req.socket.remoteAddress) || "unknown";
}

function send(res, response) {
  const headers = { ...response.headers };
  let payload = "";
  if (response.body !== null) {
    payload = JSON.stringify(response.body);
    headers["Content-Type"] = "application/json; charset=utf-8";
  }
  res.writeHead(response.status, headers);
  res.end(payload);
}

function createNodeHandler(app) {
  return async function handler(req, res) {
    const url = new URL(req.url, "http://localhost");
    const rewritten = url.searchParams.get(ROUTE_PARAM);
    const path = rewritten !== null ? "/" + rewritten : url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) : url.pathname;
    let body;
    try {
      body = await readBody(req);
    } catch (error) {
      return send(res, { status: error.tooLarge ? 413 : 400, headers: {}, body: { error: "bad-request" } });
    }
    send(res, await app.handle({ method: req.method, path, headers: req.headers, body, ip: clientIp(req) }));
  };
}

module.exports = { createNodeHandler };
