#!/usr/bin/env node
/* Próba: beenged-e a Kifli MCP szervere egy saját alkalmazást?
   Lekéri a szerver OAuth-leírását, és megmutatja, van-e nyilvános kliensregisztráció.
   A `--register <visszahívási cím>` kapcsolóval meg is próbál regisztrálni egy klienst (ez létrehoz egy bejegyzést a Kiflinél).

   Használat:
     node scripts/kifli-probe.js
     node scripts/kifli-probe.js --register https://a-te-cimed.vercel.app/api/kifli/callback */

const MCP_ORIGIN = "https://mcp.kifli.hu";
const METADATA_PATHS = ["/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"];

async function getJson(url) {
  try {
    const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    const text = await response.text();
    try {
      return { status: response.status, body: JSON.parse(text) };
    } catch {
      return { status: response.status, body: null, text: text.slice(0, 200) };
    }
  } catch (error) {
    return { status: 0, body: null, text: String(error.message || error) };
  }
}

async function main() {
  const registerIndex = process.argv.indexOf("--register");
  const redirectUri = registerIndex > 0 ? process.argv[registerIndex + 1] : null;
  let authServer = null;

  for (const path of METADATA_PATHS) {
    const result = await getJson(MCP_ORIGIN + path);
    console.log(`\n${path} → ${result.status || "nem érhető el"}`);
    if (!result.body) {
      if (result.text) console.log("  " + result.text);
      continue;
    }
    for (const key of ["issuer", "authorization_servers", "authorization_endpoint", "token_endpoint", "registration_endpoint", "scopes_supported", "grant_types_supported", "code_challenge_methods_supported", "client_id_metadata_document_supported"]) {
      if (result.body[key] !== undefined) console.log(`  ${key}: ${JSON.stringify(result.body[key])}`);
    }
    if (result.body.authorization_endpoint) authServer = result.body;
    if (!authServer && Array.isArray(result.body.authorization_servers) && result.body.authorization_servers[0]) {
      const linked = await getJson(result.body.authorization_servers[0].replace(/\/$/, "") + "/.well-known/oauth-authorization-server");
      if (linked.body) authServer = linked.body;
    }
  }

  console.log("\nÉrtékelés:");
  if (!authServer) return console.log("  Nem találtam OAuth-leírást. A Kifli szervere innen nem érhető el, vagy nem szabványos úton hirdeti magát.");
  if (!authServer.registration_endpoint) {
    return console.log("  Nincs nyilvános kliensregisztráció. Saját alkalmazáshoz a Kiflitől kell kliensazonosítót kérni.");
  }
  console.log("  Van nyilvános kliensregisztráció: elvileg egy saját alkalmazás is regisztrálhat.");
  if (!redirectUri) return console.log("  A tényleges próbához futtasd újra a --register <visszahívási cím> kapcsolóval.");

  const response = await fetch(authServer.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Hétfogás (próba)", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }),
  });
  const body = await response.json().catch(() => null);
  console.log(`  Regisztráció → ${response.status}`);
  console.log(body && body.client_id ? `  Sikerült. Kliensazonosító: ${body.client_id}` : "  Nem sikerült: " + JSON.stringify(body));
}

main();
