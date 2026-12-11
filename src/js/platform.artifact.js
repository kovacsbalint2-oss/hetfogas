/* Futtatási környezet: Claude-artifact. A képességeket a Claude futtatókörnyezete adja (`window.claude.use`):
   nyelvi modell, a néző saját Kifli-csatlakozója és a családdal megosztott tár. */

const FEATURES = { kifli: true, account: false };

/* Az artifactban nincs bejelentkezés: a böngészős mentés azé, aki az oldalt nézi. */
const Platform = { ready: () => Promise.resolve() };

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

/* A nyelvi modell kérései szándék szerint. A válasz nem megbízható: a hívó a Domain.parse* függvényekkel ellenőrzi. */
const Ai = (() => {
  async function askJson(prompt, modelTier = "default") {
    const sampler = await Capabilities.get("sample");
    if (!sampler) throw new AppError(ERROR.NO_LLM);
    try {
      return await sampler.json(prompt, { modelTier, cache: false });
    } catch {
      // A modell hibakódjai nem a Kifliről szólnak: egyetlen saját kódra fordítjuk őket.
      throw new AppError(ERROR.LLM_FAILED);
    }
  }

  return {
    week: (state, problems) => askJson(Prompts.week(state, problems)),
    swap: (state, dayIndex, slot, problem) => askJson(Prompts.swap(state, dayIndex, slot, problem)),
    steps: (meal) => askJson(Prompts.steps(meal), "quick"),
    guide: (meal, settings) => askJson(Prompts.guide(meal, settings)),
    nutrition: (meals, settings) => askJson(Prompts.nutrition(meals, settings), "quick"),
    productChoice: (itemsWithCandidates) => askJson(Prompts.productChoice(itemsWithCandidates)),
  };
})();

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
