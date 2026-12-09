/* Apró DOM-segédek. Minden szöveg szövegcsomópontként kerül az oldalra, soha nem HTML-ként. */

const byId = (id) => document.getElementById(id);

/* Elem létrehozása. Attribútumok: `class`, `on<esemény>` kezelők, `aria-*` (mindig szövegként),
   logikai érték (igaz: üres attribútum, hamis: kimarad), minden más szövegként. */
function h(tag, attributes, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes || {})) {
    if (name === "class") element.className = value;
    else if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (name.startsWith("aria-")) element.setAttribute(name, String(value));
    else if (value === true) element.setAttribute(name, "");
    else if (value !== false && value != null) element.setAttribute(name, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    element.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return element;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/* Rajzolt tányér az étel kategóriája szerint. */
function plateArt(category) {
  const plate = PLATE_BY_CATEGORY.get(category) || DEFAULT_PLATE;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 200 200");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", "#p-" + plate);
  svg.append(use);
  return h("div", { class: "art", "aria-hidden": "true" }, svg);
}

/* Újrarajzolás úgy, hogy a billentyűzetfókusz ugyanazon a vezérlőn marad. */
function keepFocus(redraw) {
  const active = document.activeElement;
  const focusKey = active && active.dataset ? active.dataset.focusKey : null;
  redraw();
  if (!focusKey) return;
  const next = [...document.querySelectorAll("[data-focus-key]")].find((element) => element.dataset.focusKey === focusKey);
  if (next && !next.disabled) next.focus();
}

function formatDateTime(timestamp) {
  return new Date(timestamp).toLocaleString("hu-HU", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
