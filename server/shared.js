/* A kliens és a szerver közös logikája. A src/js modulok böngészős szkriptek (nem Node-modulok),
   ezért itt egy elszigetelt környezetben értékeljük ki őket, és onnan exportáljuk, amire a szervernek szüksége van.
   Így a szabályok, az ellenőrzés és a promptok egyetlen példányban léteznek. */

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE_DIR = path.join(__dirname, "..", "src", "js");
const MODULES = ["constants.js", "sample-week.js", "domain.js", "prompts.js"];
const EXPORTS = "({ Domain, Prompts, SLOTS, SLOT_LABEL, DAYS_IN_WEEK, LIMITS })";

const source = MODULES.map((name) => fs.readFileSync(path.join(SOURCE_DIR, name), "utf8")).join("\n");

// Szigorú módban, ahogy a böngészős csomagban is futnak.
module.exports = vm.runInNewContext(`"use strict";\n${source}\n${EXPORTS};`, { URL }, { filename: "shared-core.js" });
