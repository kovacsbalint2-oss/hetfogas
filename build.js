/* Összeállítja az egyfájlos alkalmazást: src/ → app/index.html.
   A Claude-artifact egyetlen HTML-dokumentumot vár beágyazott CSS-sel és JavaScripttel,
   ezért a forrás modulokban él, a közzétett fájl pedig ebből készül. Használat: node build.js */

const fs = require("node:fs");
const path = require("node:path");

const SRC = path.join(__dirname, "src");
const OUT = path.join(__dirname, "app", "index.html");

/* A sorrend számít: minden modul csak az előtte állókra épít induláskor. */
const SCRIPTS = ["constants.js", "sample-week.js", "domain.js", "services.js", "state.js", "prompts.js", "dom.js", "views.js", "actions.js", "main.js"];

const read = (...parts) => fs.readFileSync(path.join(SRC, ...parts), "utf8");

function build() {
  const scripts = SCRIPTS.map((name) => `// ===== ${name} =====\n${read("js", name).trim()}`).join("\n\n");
  const bundle = `(() => {\n"use strict";\n\n${scripts}\n})();`;
  if (bundle.includes("</script")) throw new Error("A JavaScript nem tartalmazhat </script szöveget.");
  return read("index.template.html")
    .replace("/* @styles */", () => read("styles.css").trim())
    .replace("/* @scripts */", () => bundle);
}

if (require.main === module) {
  fs.writeFileSync(OUT, build());
  console.log(`Kész: ${path.relative(__dirname, OUT)}`);
}

module.exports = { build, SCRIPTS, SRC };
