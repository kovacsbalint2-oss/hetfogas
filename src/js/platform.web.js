/* Futtatási környezet: önálló webalkalmazás. A nyelvi modellt és a tárolást a saját szerverünk adja (/api),
   a felhasználó bejelentkezve, munkamenet-sütivel éri el. A promptok a szerveren készülnek, a kliens csak a szándékot küldi. */

const FEATURES = { kifli: false, account: true };

const LOGIN_PATH = "/belepes/";

const Api = (() => {
  const STATUS_CODES = { 401: ERROR.SIGNED_OUT, 429: ERROR.QUOTA };

  /* Kérés a saját szerverhez. Hibánál AppError-t dob; lejárt munkamenetnél a belépő oldalra visz. */
  async function request(method, path, body) {
    let response;
    try {
      response = await fetch("/api" + path, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Hetfogas": "1" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new AppError(ERROR.OFFLINE);
    }
    if (response.status === 401) {
      Platform.clearLocalData();
      window.location.assign(LOGIN_PATH);
      throw new AppError(ERROR.SIGNED_OUT);
    }
    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const code = STATUS_CODES[response.status] || (payload && typeof payload.error === "string" ? payload.error : ERROR.LLM_FAILED);
      throw new AppError(code);
    }
    return payload;
  }

  return {
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body ?? {}),
    put: (path, body) => request("PUT", path, body),
    delete: (path, body) => request("DELETE", path, body ?? {}),
  };
})();

/* A böngészőben tárolt adatok a bejelentkezett háztartáshoz tartoznak. Ha ugyanabban a böngészőben másik fiók
   (másik háztartás) lép be, a korábbi mentést eldobjuk, hogy ne jelenjen meg, és ne íródjon rá a másik háztartásra. */
const Platform = (() => {
  let me = null;

  function clearLocalData() {
    try {
      for (const key of LOCAL_KEYS) localStorage.removeItem(key);
    } catch {
      // Tároló nélkül nincs mit törölni.
    }
  }

  function claimLocalData(householdId) {
    try {
      if (localStorage.getItem(LOCAL_OWNER_KEY) !== householdId) clearLocalData();
      localStorage.setItem(LOCAL_OWNER_KEY, householdId);
    } catch {
      // Tároló nélkül nincs korábbi mentés, amit össze lehetne keverni.
    }
  }

  /* Az állapot betöltése előtt fut: megtudja, ki van bejelentkezve, és hozzárendeli a böngészős mentést. */
  async function ready() {
    me = await Api.get("/me");
    claimLocalData(me.household.id);
  }

  return { clearLocalData, currentUser: () => me, ready };
})();

/* A megosztott tár itt a háztartás állapota a szerveren; ugyanazt a felületet adja, mint az artifact `db` képessége. */
const Capabilities = (() => {
  const householdStore = {
    doc: () => ({
      get: async () => {
        const body = await Api.get("/state");
        return { data: () => (body && typeof body.json === "string" ? { json: body.json } : null) };
      },
      set: (value) => Api.put("/state", { json: value.json }),
    }),
  };
  return { get: (name) => Promise.resolve(name === "db" ? householdStore : null) };
})();

/* A nyelvi modell kérései szándék szerint. A válasz nem megbízható: a hívó a Domain.parse* függvényekkel ellenőrzi. */
const Ai = (() => {
  const ask = async (intent, input) => (await Api.post("/ai/" + intent, input)).result;
  return {
    week: (state, problems) => ask("week", { state, problems }),
    swap: (state, dayIndex, slot, problem) => ask("swap", { state, dayIndex, slot, problem }),
    steps: (meal) => ask("steps", { meal }),
    guide: (meal, settings) => ask("guide", { meal, settings }),
    nutrition: (meals, settings) => ask("nutrition", { meals, settings }),
    productChoice: () => Promise.reject(new AppError(ERROR.KIFLI_UNAVAILABLE)),
  };
})();

/* A Kifli-bekötés az önálló alkalmazásban még nincs meg: a felület a gombjait el is rejti (FEATURES.kifli). */
const Kifli = (() => {
  const unavailable = () => Promise.reject(new AppError(ERROR.KIFLI_UNAVAILABLE));
  return { addToCart: unavailable, checkoutUrl: unavailable, searchProducts: unavailable };
})();
