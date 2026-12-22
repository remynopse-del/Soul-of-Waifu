# Soul of Waifu — secure cloud AI gateway

This gateway exposes an OpenAI-compatible endpoint for the existing **Open AI** provider settings. It routes:
- `free` → Cloudflare Workers AI (`@cf/zai-org/glm-4.7-flash`).
- `ollama:gemma4:31b` or another `ollama:<model-id>` → Ollama Cloud.

The browser never receives either upstream provider key. Cloudflare Access protects the Worker, and the Worker independently validates the Access JWT cookie (issuer, audience, expiry and RS256 signature). Requests are restricted to the configured app origin.

## Prerequisites

1. A Cloudflare account with Workers AI enabled.
2. A Cloudflare API token with **Workers AI: Read** and **Workers AI: Edit/Run** permissions as required by the account dashboard.
3. An Ollama account and API key only if you want the Ollama Cloud option.
4. A Cloudflare Zero Trust Access application protecting the entire Worker hostname (for example `soul-of-waifu-cloud-ai.<subdomain>.workers.dev/*`). Configure an allow policy for your own email address. Do not make this Access application public.
5. The Access application AUD tag and your team domain.

## Deploy

From this directory:

```sh
npm install --save-dev wrangler
npx wrangler login
npx wrangler deploy
```

Then set secrets (never commit these values):

```sh
npx wrangler secret put CF_ACCOUNT_ID
npx wrangler secret put CF_API_TOKEN
npx wrangler secret put ACCESS_AUD
# Optional — only if you intend to use Ollama Cloud:
npx wrangler secret put OLLAMA_API_KEY
```

Edit `wrangler.toml` and replace `ACCESS_TEAM_DOMAIN` with your actual team domain. Set `APP_ORIGIN` to the exact origin that serves the companion (no trailing slash). Redeploy after changing vars.

## Companion settings

In **Settings → API Providers**:
1. Choose **Open AI** (the app already supports arbitrary OpenAI-compatible base URLs).
2. API base URL: `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/v1`
3. Leave the provider API-key field empty. Cloudflare Access supplies the browser login session; upstream API keys stay in Worker secrets.
4. Model: `free` for the free Workers AI route, or `ollama:gemma4:31b` for Ollama Cloud.
5. Sign in through the Cloudflare Access page once in the same browser.

The web client includes cookies for `*.workers.dev` requests so the Access session is sent. If you use a custom Worker domain instead, adapt the credentialed-fetch hostname check in `src/lib/api/chat-client.ts` and `src/lib/api/models-fetcher.ts`.

## Cost and limits

Workers AI currently includes 10,000 Neurons per day at no charge on the Free plan; usage above that requires the Paid plan and is billed. Some models require paid billing. The selected GLM-4.7-Flash model is listed by Cloudflare among models available on the Free plan. The Ollama route is separate and consumes your Ollama account's allowance/credits. There is no automatic paid fallback: choose the Ollama model explicitly when you want it.

## Security notes

- Never place Cloudflare or Ollama upstream keys in browser settings, GitHub Pages, or source control.
- Keep the Worker protected by Cloudflare Access. The code rejects requests without a valid Access JWT cookie.
- Keep the Worker origin restricted to your exact app origin.
- This gateway intentionally supports only fixed upstream hosts; it does not accept arbitrary proxy URLs.
- The API is for your own authenticated use. Do not remove the Access policy or publish its credentials.
