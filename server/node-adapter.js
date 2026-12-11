/* Illesztés a Node HTTP-kérései és az alkalmazás között: törzs beolvasása méretkorláttal, válasz kiírása. */

const MAX_BODY_BYTES = 256 * 1024;
const MAX_IP_LENGTH = 64;
const API_PREFIX = "/api";
const ROUTE_PARAM = "hf_route"; // a tárhely átírási szabálya ebben adja át az eredeti útvonalat

class BodyError extends Error {
  constructor(status) {
    super("hibás kéréstörzs");
    this.status = status;
  }
}

/* A kérés törzse JSON-ként. Érvénytelen JSON-ra null (az alkalmazás hibás bemenetként kezeli), túl nagy törzsre hiba. */
function readBody(req) {
  if (Number(req.headers["content-length"]) > MAX_BODY_BYTES) return Promise.reject(new BodyError(413));

  let preParsed;
  try {
    preParsed = req.body; // a futtatókörnyezet (például a Vercel) már értelmezhette; érvénytelen JSON-nál a lekérdezés hibát dob
  } catch {
    return Promise.resolve(null);
  }
  if (preParsed !== undefined) {
    const size = Buffer.byteLength(typeof preParsed === "string" ? preParsed : JSON.stringify(preParsed) || "");
    return size > MAX_BODY_BYTES ? Promise.reject(new BodyError(413)) : Promise.resolve(preParsed);
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.removeAllListeners("data");
        req.resume(); // a maradékot eldobjuk, de a kapcsolatot nem szakítjuk meg, hogy a 413-as válasz célba érjen
        reject(new BodyError(413));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => reject(new BodyError(400)));
  });
}

/* A kliens címe a korlátozásokhoz. Proxy mögött csak akkor hiszünk a fejlécnek, ha az üzemeltető megnevezte (`ipHeader`),
   mert a fejlécet máskülönben a kliens maga is beállíthatja, és így megkerülhetné az IP-alapú korlátokat. */
function clientIp(req, ipHeader) {
  const fromHeader = ipHeader ? String(req.headers[ipHeader] || "").split(",")[0].trim() : "";
  const address = fromHeader || (req.socket && req.socket.remoteAddress) || "unknown";
  return address.slice(0, MAX_IP_LENGTH);
}

function routePath(req) {
  const url = new URL(req.url, "http://localhost");
  const rewritten = url.searchParams.get(ROUTE_PARAM);
  if (rewritten !== null) return "/" + rewritten;
  return url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) : url.pathname;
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

function createNodeHandler(app, { ipHeader = null } = {}) {
  return async function handler(req, res) {
    try {
      const path = routePath(req);
      const body = await readBody(req);
      send(res, await app.handle({ method: req.method, path, headers: req.headers, body, ip: clientIp(req, ipHeader) }));
    } catch (error) {
      // Ide csak a kérés értelmezésének hibái jutnak (rossz cím, túl nagy vagy megszakadt törzs); az alkalmazás a sajátjait maga kezeli.
      if (res.headersSent) return res.end();
      send(res, { status: error instanceof BodyError ? error.status : 400, headers: { "Cache-Control": "no-store" }, body: { error: "bad-request" } });
    }
  };
}

module.exports = { MAX_BODY_BYTES, createNodeHandler };
