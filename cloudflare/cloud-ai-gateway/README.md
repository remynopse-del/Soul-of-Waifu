# Soul of Waifu — free cloud AI gateway

This gateway exposes an OpenAI-compatible endpoint for the companion's existing **Open AI** provider. It has two free-tier routes:
- `free` → Cloudflare Workers AI, defaulting to `@cf/zai-org/glm-4.7-flash`.
- `groq:openai/gpt-oss-120b` or `groq:openai/gpt-oss-20b` → Groq's free API tier.

No Ollama Cloud or paid inference route is included. Free quotas are limited and may change; when a provider's quota is exhausted, the request returns that provider's error. There is no automatic paid fallback.

## Security architecture

The browser never receives the upstream provider keys. Cloudflare Access protects the Worker, and the Worker validates the Access JWT (issuer, audience, expiry and RS256 signature). Requests are restricted to the exact configured app origin. The gateway only calls fixed provider hosts; it is not an open proxy.

## Accounts and free prerequisites

1. A Cloudflare account with Workers AI enabled (Workers Free includes a daily free Neurons allocation).
2. A Cloudflare API token with the permissions needed to invoke Workers AI.
3. A free GroqCloud account and API key if you want the Groq route.
4. A Cloudflare Zero Trust Access application protecting the Worker hostname. Add an allow policy for your own email; do not make the Worker public.
5. The Access application AUD tag and your Cloudflare team domain.

## Deploy from GitHub Actions (no browser automation wallet required)

The included workflow deploys the Worker when changes to this directory are pushed to `main`. GitHub Actions is used for deployment; no paid browser automation service is needed.

Add these GitHub repository Actions secrets under **Settings → Secrets and variables → Actions**:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `CF_API_TOKEN` (Workers AI API token)
- `ACCESS_AUD`
- `GROQ_API_KEY` (optional; needed only for Groq)

Set the non-secret values in `wrangler.toml`: replace `ACCESS_TEAM_DOMAIN` with your Cloudflare Zero Trust team domain and set `APP_ORIGIN` to the exact origin serving the companion. The current GitHub Pages origin is `https://remynopse-del.github.io`; verify this matches the published app.

Then merge this feature branch into `main`. GitHub Actions will deploy the Worker automatically. The workflow uses the Cloudflare Wrangler action and GitHub-hosted runners.

For a one-time manual deployment instead, install Wrangler and run `npx wrangler login`, then `npx wrangler deploy` from this directory. Set Worker secrets with `npx wrangler secret put CF_API_TOKEN`, `ACCESS_AUD`, and (optionally) `GROQ_API_KEY`.

## Companion settings

In **Settings → API Providers → Open AI**:
1. API base URL: `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/v1`
2. Leave the provider API-key field empty; Cloudflare Access authenticates the browser session.
3. Model: `free` for Cloudflare Workers AI, or `groq:openai/gpt-oss-120b` for Groq.
4. Sign in through the Cloudflare Access login page in the same browser.

The companion's fetch layer includes credentials for `*.workers.dev` requests so the Access session is sent. If you use a custom Worker domain, update the hostname check in `src/lib/api/chat-client.ts` and `src/lib/api/models-fetcher.ts`.

## Free quotas and privacy

- Cloudflare Workers AI Free currently includes 10,000 Neurons/day. The number of chats depends on model and prompt size. Some models require paid billing; GLM-4.7-Flash is listed among models available on the Free plan.
- Groq has model-specific free rate and daily token limits. Check the limits displayed for your own Groq organization.
- Never send sensitive/private companion conversations to a provider unless you have reviewed its data-use terms and are comfortable with them.
- Keep all API keys in Worker secrets or GitHub Actions secrets. Never paste them into the app, a public issue, or source code.
