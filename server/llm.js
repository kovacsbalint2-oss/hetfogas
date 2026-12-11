/* Nyelvi modell az Anthropic Messages API-n keresztül. A válaszból JSON-t olvasunk ki; a tartalmát a hívó ellenőrzi. */

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 2000;
const REQUEST_TIMEOUT_MS = 55000;

class LlmError extends Error {}

/* JSON kiolvasása a modell szövegéből: tisztán, kódblokkból, vagy a szövegbe ágyazott első objektumból/tömbből. */
function extractJson(text) {
  const candidates = [text.trim()];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) candidates.push(fenced[1].trim());
  const starts = [text.indexOf("{"), text.indexOf("[")].filter((index) => index >= 0);
  if (starts.length) {
    const start = Math.min(...starts);
    const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
    if (end > start) candidates.push(text.slice(start, end + 1));
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // a következő jelölttel próbálkozunk
    }
  }
  throw new LlmError("A modell válasza nem volt JSON.");
}

function createAnthropicLlm({ apiKey, models, fetchImpl = fetch }) {
  /* `tier`: "default" vagy "quick" (rövid, olcsó kérésekhez); `maxTokens`: a válasz felső korlátja, ami a költséget is korlátozza. */
  async function askJson(prompt, { tier = "default", maxTokens = DEFAULT_MAX_TOKENS } = {}) {
    let body;
    try {
      const response = await fetchImpl(API_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": API_VERSION },
        body: JSON.stringify({ model: models[tier] || models.default, max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new LlmError("A modell hibát adott: HTTP " + response.status);
      body = await response.json();
    } catch (error) {
      throw error instanceof LlmError ? error : new LlmError("A modell nem érhető el: " + (error && error.name ? error.name : "ismeretlen hiba"));
    }
    const text = (Array.isArray(body.content) ? body.content : [])
      .filter((block) => block && block.type === "text")
      .map((block) => block.text)
      .join("");
    return extractJson(text);
  }

  return { askJson };
}

module.exports = { LlmError, createAnthropicLlm, extractJson };
