# Soul of Waifu — free cloud AI gateway

This gateway exposes an OpenAI-compatible endpoint for the companion's existing **Open AI** provider. It has two no-subscription inference routes:
- `free` → Cloudflare Workers AI, default model `@cf/zai-org/glm-4.7-flash`.
- `groq:openai/gpt-oss-120b` or `groq:openai/gpt-oss-20b` → Groq's Free API plan.

No Ollama Cloud, paid automation service, or local GPU is required. Provider quotas are limited and may change. There is no paid fallback.

## Security design

- Provider API keys are stored only as Cloudflare Worker secrets; they are never sent to the browser.
- The companion sends a separate, random gateway key in its existing OpenAI API-key field. The gateway key is stored as a GitHub Actions secret and a Worker secret, not in source control.
- The gateway key must be at least 32 characters. Rotate it by changing the GitHub Actions secret and rerunning deployment, then update the companion's API-key field.
- Requests are restricted to the configured `APP_ORIGIN`. CORS is not authentication; the bearer gateway key is the actual access control.
- The gateway only calls fixed Cloudflare and Groq API hosts. It is not an arbitrary URL proxy.
- The companion stores the gateway key in browser-side provider settings and sends it from the browser. **This is suitable for a personal/private companion deployment, not a public multi-user website.** Anyone who can use the public app and inspect its browser storage/network requests may recover a shared gateway key and consume its quota. CORS does not prevent non-browser clients from calling the Worker. Do not publish this shared-key setup as an open public service. For a public multi-user deployment, add per-user authentication and server-side rate limiting (or Cloudflare Access in front of a same-origin backend) before enabling it. Treat the key like a password, don't share it, and clear it from browser settings on shared devices.

## Free prerequisites

1. Cloudflare account with Workers and Workers AI enabled.
2. GroqCloud account if you want the second provider (optional).
3. GitHub Actions secrets described below.

## One-time setup

### 1. Set the companion's origin

Open `wrangler.toml` and set `APP_ORIGIN` to the origin in the companion browser address bar, with no path or trailing slash. For example, a GitHub Pages site at `https://remynopse-del.github.io/Soul-of-Waifu/` has the origin `https://remynopse-del.github.io`.

### 2. Create Cloudflare tokens

- **CLOUDFLARE_API_TOKEN**: create a dedicated account API token with **Workers Scripts: Edit** permission for the target account. This token is used only by GitHub Actions to deploy the Worker and set its secrets.
- **CF_API_TOKEN**: create a separate Workers AI token with **Workers AI: Read** permission (Cloudflare's REST chat-completions endpoint accepts this permission).
- **CLOUDFLARE_ACCOUNT_ID**: your Cloudflare account ID (the workflow also stores this value as the Worker runtime's `CF_ACCOUNT_ID`).

Keep deployment and inference tokens separate where possible.

### 3. Create the gateway key

Generate a random value of at least 32 characters (64 hexadecimal characters is a good choice). Keep a copy in a password manager. Never commit it or send it in chat.

### 4. Optional: Groq key

Create a free GroqCloud API key. The Groq provider can be omitted; Cloudflare Workers AI still works without it.

### 5. Add GitHub Actions secrets

In the repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

Required:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `CF_API_TOKEN`
- `GATEWAY_API_KEY`

Optional:
- `GROQ_API_KEY`

Do not add these values as ordinary repository variables or commit them in files.

### 6. Deploy

Merge the pull request into `main`, then add the GitHub Actions secrets. Deployment is intentionally manual so merging cannot trigger a failed or unintended deployment before you configure credentials. Open **Actions → Deploy free cloud AI gateway → Run workflow** to deploy the Worker and apply its runtime secrets.

The workflow uses GitHub-hosted runners and free-tier Wrangler tooling; GitHub Actions minutes and Cloudflare account quotas still apply.

## Connect the companion

In **Settings → API Providers → Open AI**:

- API base URL: `https://soul-of-waifu-cloud-ai.YOUR-CLOUDFLARE-SUBDOMAIN.workers.dev/v1`
- API key: the random `GATEWAY_API_KEY` value you created.
- Model: `free` or `groq:openai/gpt-oss-120b`.

Save the provider settings. Select that provider for the character or global chat settings. The model list endpoint is authenticated and returns only configured models.

## Free usage limits

- Cloudflare Workers AI Free includes 10,000 Neurons per day. Model-specific pricing means the number of chats depends on prompt and response length.
- Groq Free has model-specific requests-per-minute, requests-per-day, and token quotas. Check your account's current limits.
- If one provider reaches its free quota, switch to the other model manually. There is no paid fallback.

## Troubleshooting

- **401 Invalid gateway key**: confirm the exact gateway key is in the companion's API-key field and the `GATEWAY_API_KEY` Actions secret; rerun the deployment workflow after rotating it.
- **403 Origin not allowed**: check `APP_ORIGIN` exactly matches the browser origin, including scheme and subdomain but excluding the path.
- **503 Cloudflare not configured**: verify `CLOUDFLARE_ACCOUNT_ID` and `CF_API_TOKEN` Actions secrets, then rerun deployment.
- **503 Groq not configured**: add `GROQ_API_KEY` and rerun deployment.
- **429 / quota errors**: switch to the other free provider or wait for quota reset.

