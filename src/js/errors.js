/* Egységes hibatípus és a felhasználónak szóló hibaüzenetek. Mindkét futtatási környezet (Claude-artifact, önálló web) ezt használja. */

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
  SIGNED_OUT: "signed-out",
  QUOTA: "quota",
  OFFLINE: "offline",
  UPSTREAM: "upstream_error",
};

function toAppError(error, fallbackCode) {
  if (error instanceof AppError) return error;
  const source = error && typeof error === "object" ? error : {};
  return new AppError(typeof source.code === "string" ? source.code : fallbackCode, typeof source.message === "string" ? source.message : "", source);
}

/* Felhasználónak szóló hibaüzenet a hibakódból. `action` a megszakadt művelet rövid neve. */
function describeError(error, { cartWrite = false } = {}) {
  const code = error instanceof AppError ? error.code : "";
  switch (code) {
    case ERROR.NO_LLM:
      return "Ehhez Claude kell, de ebben a nézetben nem érhető el. Nyisd meg az oldalt a Claude-ban bejelentkezve.";
    case ERROR.LLM_FAILED:
      return "Claude most nem válaszolt. Próbáld újra egy perc múlva.";
    case ERROR.QUOTA:
      return "Mára elfogyott a keret: a háztartás elérte a napi generálási limitet. Holnap újra próbálhatod.";
    case ERROR.SIGNED_OUT:
      return "Lejárt a bejelentkezésed. Lépj be újra.";
    case ERROR.OFFLINE:
      return "A szerver most nem érhető el. Ellenőrizd a kapcsolatot, és próbáld újra.";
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
