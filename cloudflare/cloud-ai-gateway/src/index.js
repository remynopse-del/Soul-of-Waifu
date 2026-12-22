const DEFAULT_FREE_MODEL = "@cf/zai-org/glm-4.7-flash";
const OLLAMA_BASE = "https://ollama.com/v1";
let jwksCache = { expiresAt: 0, keys: [] };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = origin === env.APP_ORIGIN;
  return {
    "access-control-allow-origin": allowed ? origin : "null",
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, Authorization",
    "access-control-max-age": "600",
    "vary": "Origin",
  };
}
function b64urlToBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function decodePart(value) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(value)));
}
async function getJwks(issuer) {
  if (Date.now() < jwksCache.expiresAt && jwksCache.keys.length) return jwksCache.keys;
  const response = await fetch(`${issuer}/cdn-cgi/access/certs`, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Could not retrieve Cloudflare Access signing keys.");
  const data = await response.json();
  jwksCache = { keys: Array.isArray(data.keys) ? data.keys : [], expiresAt: Date.now() + 10 * 60 * 1000 };
  return jwksCache.keys;
}
function getAccessToken(request) {
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (assertion) return assertion;
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\\s*)CF_Authorization=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}
async function verifyAccess(request, env) {
  const token = getAccessToken(request);
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return false;
  const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\\/\\//, "").replace(/\\/$/, "");
  const issuer = `https://${team}`;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const header = decodePart(parts[0]);
    const claims = decodePart(parts[1]);
    if (header.alg !== "RS256" || !header.kid) return false;
    if (claims.iss !== issuer || Number(claims.exp || 0) <= Math.floor(Date.now() / 1000)) return false;
    if (claims.nbf && Number(claims.nbf) > Math.floor(Date.now() / 1000) + 60) return false;
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(env.ACCESS_AUD)) return false;
    const jwk = (await getJwks(issuer)).find((key) => key.kid === header.kid);
    if (!jwk) return false;
    const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    return await crypto.subtle.verify({ name: "RSASSA-PKCS1-v1_5" }, publicKey, b64urlToBytes(parts[2]), signed);
  } catch {
    return false;
  }
}
function modelList() {
  return json({
    object: "list",
    data: [
      { id: "free", object: "model", owned_by: "cloudflare-workers-ai" },
      { id: "ollama:gemma4:31b", object: "model", owned_by: "ollama-cloud" },
      { id: "ollama:gpt-oss:120b-cloud", object: "model", owned_by: "ollama-cloud" },
    ],
  });
}
async function routeChat(request, env) {
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) {
    return json({ error: { message: "Cloudflare Workers AI is not configured. Set CF_ACCOUNT_ID and CF_API_TOKEN.", type: "configuration_error" } }, 503);
  }
  const raw = await request.text();
  if (raw.length > 1_000_000) return json({ error: { message: "Request body exceeds 1 MB." } }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: { message: "Invalid JSON body." } }, 400); }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: { message: "A non-empty messages array is required." } }, 400);
  }
  const requested = String(body.model || "free");
  let upstream;
  let headers = { "content-type": "application/json", "accept": body.stream ? "text/event-stream" : "application/json" };
  if (requested.startsWith("ollama:")) {
    if (!env.OLLAMA_API_KEY) return json({ error: { message: "Ollama Cloud is not enabled. Add OLLAMA_API_KEY as a Worker secret." } }, 503);
    body.model = requested.slice("ollama:".length);
    upstream = `${OLLAMA_BASE}/chat/completions`;
    headers.authorization = `Bearer ${env.OLLAMA_API_KEY}`;
  } else {
    body.model = requested === "free" ? DEFAULT_FREE_MODEL : requested;
    if (!body.model.startsWith("@cf/")) {
      return json({ error: { message: "Unknown model. Use 'free' or an 'ollama:<model>' model ID." } }, 400);
    }
    upstream = `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/ai/v1/chat/completions`;
    headers.authorization = `Bearer ${env.CF_API_TOKEN}`;
  }
  const response = await fetch(upstream, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: request.signal,
  });
  const responseHeaders = new Headers({
    "content-type": response.headers.get("content-type") || (body.stream ? "text/event-stream" : "application/json"),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}
export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      if (cors["access-control-allow-origin"] === "null") return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: cors });
    }
    if (cors["access-control-allow-origin"] === "null") return json({ error: "Origin not allowed." }, 403);
    if (!(await verifyAccess(request, env))) return json({ error: "Cloudflare Access login required." }, 401, cors);
    if (request.method === "GET" && url.pathname === "/v1/models") {
      const response = modelList();
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(cors)) headers.set(key, value);
      return new Response(response.body, { status: response.status, headers });
    }
    if (request.method === "POST" && url.pathname === "/v1/chat/completions") {
      try {
        const response = await routeChat(request, env);
        const headers = new Headers(response.headers);
        for (const [key, value] of Object.entries(cors)) headers.set(key, value);
        return new Response(response.body, { status: response.status, headers });
      } catch (error) {
        return json({ error: { message: error instanceof Error ? error.message : "Upstream request failed." } }, 502, cors);
      }
    }
    return json({ error: "Not found." }, 404, cors);
  },
};
