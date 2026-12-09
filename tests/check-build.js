/* Ellenőrzi, hogy a repóban lévő app/index.html megegyezik-e azzal, amit a forrásból a build előállít. */
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("../build.js");

const committed = fs.readFileSync(path.join(__dirname, "..", "app", "index.html"), "utf8");
if (committed !== build()) {
  console.error("Az app/index.html elavult: futtasd az `npm run build` parancsot, és commitold az eredményt.");
  process.exit(1);
}
console.log("Az app/index.html naprakész.");
