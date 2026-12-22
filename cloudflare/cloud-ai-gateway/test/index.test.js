import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const origin = "https://remynopse-del.github.io";
const gatewayKey = "test-gateway-key-".repeat(4);
const env = {
  APP_ORIGIN: origin,
  GATEWAY_API_KEY: gatewayKey,
  CF_ACCOUNT_ID: "test-account",
  CF_API_TOKEN: "test-cloudflare-token",
  GROQ_API_KEY: "test-groq-token",
};

function request(path, { method = "GET", body, key = gatewayKey, requestOrigin = origin } = {}) {
  const headers = { Origin: requestOrigin };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`https://gateway.example.workers.dev${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("rejects missing or invalid gateway keys", async () => {
  const response = await worker.fetch(request("/v1/models", { key: "" }), env);
  assert.equal(response.status, 401);
});

test("rejects browser origins not explicitly allowed", async () => {
  const response = await worker.fetch(request("/v1/models", { requestOrigin: "https://attacker.example" }), env);
  assert.equal(response.status, 403);
});

test("lists only configured free provider models", async () => {
  const response = await worker.fetch(request("/v1/models"), env);
  assert.equal(response.status, 200);
  const payload = await response.json();
  const ids = payload.data.map((model) => model.id);
  assert.ok(ids.includes("free"));
  assert.ok(ids.includes("groq:openai/gpt-oss-120b"));
  assert.ok(ids.includes("groq:openai/gpt-oss-20b"));
  assert.ok(ids.includes("cloudflare:@cf/zai-org/glm-4.7-flash"));
});

test("routes free model requests to Cloudflare without exposing its key", async () => {
  const originalFetch = globalThis.fetch;
  let target;
  let upstreamInit;
  globalThis.fetch = async (url, init) => {
    target = String(url);
    upstreamInit = init;
    return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok" } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const response = await worker.fetch(request("/v1/chat/completions", {
      method: "POST",
      body: { model: "free", messages: [{ role: "user", content: "hello" }] },
    }), env);
    assert.equal(response.status, 200);
    assert.equal(target, "https://api.cloudflare.com/client/v4/accounts/test-account/ai/v1/chat/completions");
    assert.equal(upstreamInit.headers.authorization, "Bearer test-cloudflare-token");
    assert.equal(JSON.parse(upstreamInit.body).model, "@cf/zai-org/glm-4.7-flash");
    const responseText = await response.text();
    assert.ok(!responseText.includes("test-cloudflare-token"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("routes Groq model requests to the fixed Groq endpoint", async () => {
  const originalFetch = globalThis.fetch;
  let target;
  let upstreamInit;
  globalThis.fetch = async (url, init) => {
    target = String(url);
    upstreamInit = init;
    return new Response(JSON.stringify({ choices: [] }), { status: 200 });
  };
  try {
    const response = await worker.fetch(request("/v1/chat/completions", {
      method: "POST",
      body: { model: "groq:openai/gpt-oss-120b", messages: [{ role: "user", content: "hello" }] },
    }), env);
    assert.equal(response.status, 200);
    assert.equal(target, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(upstreamInit.headers.authorization, "Bearer test-groq-token");
    assert.equal(JSON.parse(upstreamInit.body).model, "openai/gpt-oss-120b");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects arbitrary upstream model identifiers", async () => {
  const response = await worker.fetch(request("/v1/chat/completions", {
    method: "POST",
    body: { model: "https://attacker.example", messages: [{ role: "user", content: "hello" }] },
  }), env);
  assert.equal(response.status, 400);
});
