/* Összeállítja az egyfájlos alkalmazást a src/ tartalmából, két futtatási környezetre:
   - artifact: app/index.html, Claude-artifactként fut (a képességeket a Claude adja);
   - web: a public/ mappa, az önálló webalkalmazás kliense és oldalai (a szerver /api végpontjait hívja).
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

/* ---------- az önálló webalkalmazás fájljai ---------- */

const GOOGLE_FONTS_LINK = /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/;
const INLINE_SCRIPT = /<script>([\s\S]*?)<\/script>/g;

/* A betűtípusok a saját tárhelyről jönnek (a látogató címe így nem jut el harmadik félhez). A fájlok a Fontsource
   csomagjaiból származnak; a magyar szöveghez a latin és a bővített latin készlet kell. */
const FONTS = [
  { family: "Bricolage Grotesque", packageName: "@fontsource-variable/bricolage-grotesque", stylesheet: "opsz.css" },
  { family: "Onest", packageName: "@fontsource-variable/onest", stylesheet: "wght.css" },
];
const FONT_SUBSETS = /-latin(-ext)?-/;

function fontFiles() {
  const files = {};
  const rules = [];
  for (const font of FONTS) {
    const packageDir = path.join(ROOT, "node_modules", font.packageName);
    const blocks = fs.readFileSync(path.join(packageDir, font.stylesheet), "utf8").match(/@font-face\s*{[^}]*}/g) || [];
    const wanted = blocks.filter((block) => FONT_SUBSETS.test(block));
    if (!wanted.length) throw new Error("Nem található betűkészlet: " + font.packageName);
    for (const block of wanted) {
      const fileName = block.match(/url\(\.\/files\/([^)]+)\)/)[1];
      files["fonts/" + fileName] = fs.readFileSync(path.join(packageDir, "files", fileName));
      rules.push(block.replace(/font-family:[^;]+;/, `font-family: "${font.family}";`).replace("./files/", ""));
    }
    files[`fonts/LICENSE-${font.family.replace(/ /g, "-")}.txt`] = fs.readFileSync(path.join(packageDir, "LICENSE"));
  }
  files["fonts/fonts.css"] = rules.join("\n\n") + "\n";
  return files;
}

/* Egy oldal a webes kiadáshoz: a betűk helyi stíluslapról, a beágyazott szkriptek külön fájlból jönnek,
   így a tartalombiztonsági szabály (CSP) tilthatja a beágyazott szkriptet. Visszaadja az oldalt és a kiemelt szkripteket. */
function webPage(html, scriptName) {
  const files = {};
  let count = 0;
  const page = html.replace(GOOGLE_FONTS_LINK, '<link rel="stylesheet" href="/fonts/fonts.css">').replace(INLINE_SCRIPT, (_, code) => {
    count += 1;
    const file = `assets/${scriptName}${count > 1 ? "-" + count : ""}.js`;
    files[file] = code.trim() + "\n";
    return `<script src="/${file}"></script>`;
  });
  if (/https?:\/\/(?!www\.w3\.org)/.test(page.replace(/<a [^>]*>/g, ""))) throw new Error("Külső erőforrás maradt az oldalban: " + scriptName);
  return { page, files };
}

/* Az önálló webalkalmazás minden kiszolgált fájlja: útvonal (a public/ mappán belül) → tartalom. */
function webFiles() {
  const sources = [
    ["app/index.html", "app", build("web")],
    ["index.html", "landing", fs.readFileSync(path.join(ROOT, "landing", "index.html"), "utf8")],
    ["belepes/index.html", "belepes", read("pages", "belepes.html")],
    ["adatkezeles/index.html", "adatkezeles", read("pages", "adatkezeles.html")],
  ];
  const files = fontFiles();
  for (const [out, scriptName, html] of sources) {
    const { page, files: scripts } = webPage(html, scriptName);
    Object.assign(files, scripts, { [out]: page });
  }
  return files;
}

function writeAll() {
  const artifact = TARGETS.artifact.out;
  fs.mkdirSync(path.dirname(artifact), { recursive: true });
  fs.writeFileSync(artifact, build("artifact"));
  console.log(`Kész: ${path.relative(ROOT, artifact)}`);

  const publicDir = path.join(ROOT, "public");
  fs.rmSync(publicDir, { recursive: true, force: true });
  for (const [name, content] of Object.entries(webFiles())) {
    const file = path.join(publicDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  console.log("Kész: public/");
}

if (require.main === module) writeAll();

module.exports = { build, webFiles, writeAll, SRC, TARGETS };
