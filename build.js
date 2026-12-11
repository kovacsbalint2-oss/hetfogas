/* Összeállítja az egyfájlos alkalmazást a src/ tartalmából, két futtatási környezetre:
   - artifact: app/index.html, Claude-artifactként fut (a képességeket a Claude adja);
   - web: public/app/index.html, az önálló webalkalmazás kliense (a szerver /api végpontjait hívja).
   A két változat ugyanabból a kódból készül, csak a platform modul különbözik. Használat: node build.js */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = __dirname;
const SRC = path.join(ROOT, "src");

const CORE_BEFORE_PLATFORM = ["constants.js", "sample-week.js", "domain.js", "errors.js", "prompts.js"];
const CORE_AFTER_PLATFORM = ["state.js", "dom.js", "views.js", "actions.js", "main.js"];

/* A sorrend számít: minden modul csak az előtte állókra épít induláskor. */
const TARGETS = {
  artifact: {
    out: path.join(ROOT, "app", "index.html"),
    scripts: [...CORE_BEFORE_PLATFORM, "platform.artifact.js", ...CORE_AFTER_PLATFORM],
  },
  web: {
    out: path.join(ROOT, "public", "app", "index.html"),
    // A promptok a szerveren készülnek, a webes kliensbe nem kerülnek bele.
    scripts: [...CORE_BEFORE_PLATFORM.filter((name) => name !== "prompts.js"), "platform.web.js", ...CORE_AFTER_PLATFORM, "account.web.js"],
  },
};

const read = (...parts) => fs.readFileSync(path.join(SRC, ...parts), "utf8");

function build(targetName = "artifact") {
  const target = TARGETS[targetName];
  if (!target) throw new Error("Ismeretlen build cél: " + targetName);
  const scripts = target.scripts.map((name) => `// ===== ${name} =====\n${read("js", name).trim()}`).join("\n\n");
  const bundle = `(() => {\n"use strict";\n\n${scripts}\n})();`;
  if (bundle.includes("</script")) throw new Error("A JavaScript nem tartalmazhat </script szöveget.");
  return read("index.template.html")
    .replace("/* @styles */", () => read("styles.css").trim())
    .replace("/* @scripts */", () => bundle);
}

/* Az önálló webalkalmazás statikus oldalai: kezdőlap, belépés, adatkezelés. */
function copyStaticPages() {
  const pages = [
    [path.join(ROOT, "landing", "index.html"), path.join(ROOT, "public", "index.html")],
    [path.join(SRC, "pages", "belepes.html"), path.join(ROOT, "public", "belepes", "index.html")],
    [path.join(SRC, "pages", "adatkezeles.html"), path.join(ROOT, "public", "adatkezeles", "index.html")],
  ];
  for (const [from, to] of pages) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

function writeAll() {
  for (const [name, target] of Object.entries(TARGETS)) {
    fs.mkdirSync(path.dirname(target.out), { recursive: true });
    fs.writeFileSync(target.out, build(name));
    console.log(`Kész: ${path.relative(ROOT, target.out)}`);
  }
  copyStaticPages();
}

if (require.main === module) writeAll();

module.exports = { build, writeAll, SRC, TARGETS };
