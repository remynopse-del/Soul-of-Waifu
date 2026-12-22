const DEFAULT_FREE_MODEL = "@cf/zai-org/glm-4.7-flash";
const CLOUDFLARE_MODELS = new Set([DEFAULT_FREE_MODEL, "@cf/google/gemma-4-26b-a4b-it"]);
const GROQ_MODELS = new Set(["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
const GROQ_BASE = "https://api.groq.com/openai/v1";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
  });
}
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.APP_ORIGIN || "").split(",").map((v) => v.trim()).filter(Boolean).includes(origin);
  return {
    "access-control-allow-origin": allowed ? origin : "null",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, Authorization",
    "access-control-max-age": "600",
    "vary": "Origin",
  };
}
function constantTimeEqual(a, b) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  const size = Math.max(left.length, right.length);
  for (let i = 0; i < size; i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}
function authorized(request, env) {
  const expected = env.GATEWAY_API_KEY || "";
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  return expected.length >= 32 && !!match && constantTimeEqual(match[1], expected);
}
function modelList(env) {
  const data = [];
  if (env.CF_ACCOUNT_ID && env.CF_API_TOKEN) {
    data.push({ id: "free", object: "model", owned_by: "cloudflare-workers-ai" });
    for (const id of CLOUDFLARE_MODELS) data.push({ id: `cloudflare:${id}`, object: "model", owned_by: "cloudflare-workers-ai" });
  }
  if (env.GROQ_API_KEY) {
    for (const id of GROQ_MODELS) data.push({ id: `groq:${id}`, object: "model", owned_by: "groq" });
  }
  return json({ object: "list", data });
}
async function routeChat(request, env) {
  const raw = await request.text();
  if (raw.length > 1_000_000) return json({ error: { message: "Request body exceeds 1 MB." } }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: { message: "Invalid JSON body." } }, 400); }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: { message: "A non-empty messages array is required." } }, 400);
  }
  const requested = String(body.model || "free");
  let upstream;
  const headers = { "content-type": "application/json", "accept": body.stream ? "text/event-stream" : "application/json" };
  if (requested.startsWith("groq:")) {
    const model = requested.slice("groq:".length);
    if (!GROQ_MODELS.has(model)) return json({ error: { message: "Unsupported Groq model." } }, 400);
    if (!env.GROQ_API_KEY) return json({ error: { message: "Groq is not configured. Add GROQ_API_KEY to Worker secrets." } }, 503);
    body.model = model;
    upstream = `${GROQ_BASE}/chat/completions`;
    headers.authorization = `Bearer ${env.GROQ_API_KEY}`;
  } else {
    const model = requested === "free" ? DEFAULT_FREE_MODEL : requested.startsWith("cloudflare:") ? requested.slice("cloudflare:".length) : "";
    if (!CLOUDFLARE_MODELS.has(model)) return json({ error: { message: "Choose 'free', a supported 'cloudflare:<model>' or 'groq:<model>' ID." } }, 400);
    if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return json({ error: { message: "Cloudflare Workers AI is not configured. Add CF_ACCOUNT_ID and CF_API_TOKEN to Worker secrets." } }, 503);
    body.model = model;
    upstream = `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/ai/v1/chat/completions`;
    headers.authorization = `Bearer ${env.CF_API_TOKEN}`;
  }
  const response = await fetch(upstream, { method: "POST", headers, body: JSON.stringify(body), signal: request.signal });
  return new Response(response.body, {
    status: response.status,
    headers: {
      "content-type": response.headers.get("content-type") || (body.stream ? "text/event-stream" : "application/json"),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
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
    if (!authorized(request, env)) return json({ error: "Invalid gateway key." }, 401, cors);
    if (request.method === "GET" && url.pathname === "/v1/models") {
      const response = modelList(env);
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
