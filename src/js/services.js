/* Külső szolgáltatások: a Claude futtatókörnyezet képességei (nyelvi modell, Kifli-csatlakozó, megosztott tár).
   Minden hiba AppError-ként jön ki innen, egységes kóddal. */

class AppError extends Error {
  constructor(code, message, details = {}) {
    super(message || code);
    this.name = "AppError";
    this.code = code;
    this.retryable = details.retryable === true;
    this.retryAfterMs = Number(details.retryAfterMs) || 0;
  }
}

const ERROR = {
  NO_LLM: "no-llm",
  LLM_FAILED: "llm-failed",
  BAD_ANSWER: "bad-answer",
  NO_RESULTS: "no-results",
  NO_MATCH: "no-match",
  KIFLI_UNAVAILABLE: "capability_disabled",
  UPSTREAM: "upstream_error",
};

function toAppError(error, fallbackCode) {
  if (error instanceof AppError) return error;
  const source = error && typeof error === "object" ? error : {};
  return new AppError(typeof source.code === "string" ? source.code : fallbackCode, typeof source.message === "string" ? source.message : "", source);
}

const Capabilities = (() => {
  const cache = new Map();

  /* A képesség névtere, vagy null, ha ebben a nézetben nem érhető el. Egyszer kérdezzük le. */
  function get(name) {
    if (!cache.has(name)) {
      const lookup = window.claude && typeof window.claude.use === "function" ? Promise.resolve(window.claude.use(name)).catch(() => null) : Promise.resolve(null);
      cache.set(name, lookup);
    }
    return cache.get(name);
  }

  return { get };
})();

const Llm = {
  /* Kérdés a nyelvi modellhez, JSON választ várva. A válasz nem megbízható: a hívó ellenőrzi. */
  async askJson(prompt, modelTier = "default") {
    const sampler = await Capabilities.get("sample");
    if (!sampler) throw new AppError(ERROR.NO_LLM);
    try {
      return await sampler.json(prompt, { modelTier, cache: false });
    } catch {
      // A modell hibakódjai nem a Kifliről szólnak: egyetlen saját kódra fordítjuk őket.
      throw new AppError(ERROR.LLM_FAILED);
    }
  },
};

const Kifli = (() => {
  async function call(tool, input) {
    const mcp = await Capabilities.get("mcp");
    if (!mcp) throw new AppError(ERROR.KIFLI_UNAVAILABLE);
    try {
      const result = await mcp.callTool(KIFLI_SERVER, tool, input);
      return result ? result.payload : null;
    } catch (error) {
      throw toAppError(error, ERROR.UPSTREAM);
    }
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /* Termékkeresés egy kötegnyi hozzávalóra. Olvasás, ezért egyszer újrapróbálható, ha a hiba ezt megengedi. */
  async function searchProducts(items) {
    const input = {
      context: "Pricing the ingredients of a weekly family meal plan.",
      queries: items.map((item) => ({ keyword: Domain.searchKeyword(item.name) })),
    };
    let payload;
    try {
      payload = await call("batch_search_products", input);
    } catch (error) {
      if (!error.retryable) throw error;
      await wait(Math.min(error.retryAfterMs || RETRY_DELAY_MS, MAX_RETRY_DELAY_MS));
      payload = await call("batch_search_products", input);
    }
    return Domain.parseSearchPayload(payload, items);
  }

  /* Kosárba írás. Soha nem próbáljuk újra magunktól: hiba esetén nem tudható, bekerült-e valami. */
  function addToCart(items) {
    return call("add_items_to_cart", { context: "Adding the weekly meal plan ingredients to the cart.", items });
  }

  async function checkoutUrl() {
    const payload = await call("get_checkout_link", { context: "Linking to the cart for review and checkout." });
    return Domain.extractCheckoutUrl(payload);
  }

  return { addToCart, checkoutUrl, searchProducts };
})();

/* Felhasználónak szóló hibaüzenet a hibakódból. `action` a megszakadt művelet rövid neve. */
function describeError(error, { cartWrite = false } = {}) {
  const code = error instanceof AppError ? error.code : "";
  switch (code) {
    case ERROR.NO_LLM:
      return "Ehhez Claude kell, de ebben a nézetben nem érhető el. Nyisd meg az oldalt a Claude-ban bejelentkezve.";
    case ERROR.LLM_FAILED:
      return "Claude most nem válaszolt. Próbáld újra egy perc múlva.";
    case ERROR.BAD_ANSWER:
      return "Claude válasza nem volt használható. Próbáld újra.";
    case ERROR.NO_RESULTS:
      return "A Kifli keresése nem adott használható találatot. Próbáld újra egy perc múlva.";
    case ERROR.NO_MATCH:
      return "A Kifli adott találatokat, de a termékek párosítása nem sikerült. Próbáld újra.";
    case "needs_reauth":
      return "A Kifli-kapcsolat lejárt. Csatlakoztasd újra a Kiflit a Claude beállításaiban (Connectors), majd próbáld újra.";
    case "server_not_connected":
    case "selection_required":
    case "server_not_found":
      return "Ehhez a Kifli csatlakozó kell. Add hozzá a Claude beállításaiban (Connectors), majd próbáld újra.";
    case "not_in_manifest":
    case "approval_required":
    case "consent_required":
      return "Az oldal nem kapott engedélyt a Kifli elérésére. Kattints újra a gombra, és engedélyezd a kérést.";
    case "blocked_by_policy":
      return "Ez a Kifli-művelet ebben a fiókban nem érhető el.";
    case ERROR.KIFLI_UNAVAILABLE:
    case "not_granted":
    case "capability_removed":
    case "held_export":
      return "A Kifli ebből a nézetből nem érhető el. Nyisd meg az oldalt a Claude-ban bejelentkezve.";
    case "tool_error":
      return "A Kifli hibát jelzett: " + String(error.message || "ismeretlen hiba").slice(0, 160);
    default:
      return cartWrite
        ? "A Kifli nem válaszolt időben. Lehet, hogy a tételek egy része már a kosárba került: nézd meg a Kifli-kosarat, mielőtt újra próbálod."
        : "Ez most nem sikerült. Próbáld újra egy perc múlva.";
  }
}
