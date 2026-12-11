/* Jelszavak, munkamenet-azonosítók és sütik. Külső függőség nélkül, a Node beépített kriptográfiájával. */

const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);

const SCRYPT = { cost: 32768, blockSize: 8, parallelization: 1, keyLength: 64, saltLength: 16 };
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024;
const SESSION_COOKIE = "hf_session";
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // félreolvasható karakterek (0/O, 1/I) nélkül
const INVITE_LENGTH = 10;

async function hashPassword(password) {
  const salt = crypto.randomBytes(SCRYPT.saltLength);
  const key = await scrypt(password, salt, SCRYPT.keyLength, { N: SCRYPT.cost, r: SCRYPT.blockSize, p: SCRYPT.parallelization, maxmem: SCRYPT_MAX_MEMORY });
  return ["scrypt", SCRYPT.cost, SCRYPT.blockSize, SCRYPT.parallelization, salt.toString("base64"), key.toString("base64")].join("$");
}

/* Igaz, ha a jelszó egyezik a tárolt lenyomattal. Hibás formátumú lenyomatra hamisat ad, nem dob. */
async function verifyPassword(password, stored) {
  const parts = typeof stored === "string" ? stored.split("$") : [];
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, cost, blockSize, parallelization, saltText, keyText] = parts;
  const expected = Buffer.from(keyText, "base64");
  const options = { N: Number(cost), r: Number(blockSize), p: Number(parallelization), maxmem: SCRYPT_MAX_MEMORY };
  try {
    const actual = await scrypt(password, Buffer.from(saltText, "base64"), expected.length, options);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/* Jelölő a számlálókulcsokhoz, hogy személyes adat (e-mail cím, IP-cím) ne kerüljön a számlálók közé.
   Titkos kulccsal készül: a kulcs nélkül a jelölő találgatással sem feleltethető meg egy címnek. */
function fingerprint(value, secret) {
  return crypto.createHmac("sha256", secret).update(String(value)).digest("hex").slice(0, 32);
}

function newSessionToken() {
  return crypto.randomBytes(32).toString("base64url");
}

/* Az adatbázisban csak a munkamenet-azonosító lenyomata van: egy kiszivárgott tábla nem ad belépést. */
function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function newInviteCode() {
  const bytes = crypto.randomBytes(INVITE_LENGTH);
  return Array.from(bytes, (byte) => INVITE_ALPHABET[byte % INVITE_ALPHABET.length]).join("");
}

function sessionCookie(token, maxAgeSeconds, secure) {
  const attributes = [`${SESSION_COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

function readSessionToken(cookieHeader) {
  if (typeof cookieHeader !== "string") return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || null;
  }
  return null;
}

module.exports = { fingerprint, hashPassword, hashToken, newInviteCode, newSessionToken, readSessionToken, sessionCookie, verifyPassword };
