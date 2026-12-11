# Deploying the dashboard to Vercel

The dashboard and the REST API (`apps/web`) run as one Next.js app. Hosting is optional: the contracts, evidence and explorer links work without it. Everything below is done by a human in the Vercel UI. Keys never go in the repo or in chat.

## 1. Create the project

1. Push the repo to GitHub.
2. In Vercel: **Add New → Project**, import the repo.
3. **Root Directory:** `apps/web`. Vercel picks up `apps/web/vercel.json` (Next.js, pnpm, frozen lockfile). Leave **Include files outside the root directory** on (the default): the app needs `packages/sdk`, `deployments/` and `docs/evidence/`.
4. **Node.js version:** 20 or later.

## 2. Environment variables (Settings → Environment Variables)

| Name | Value | Needed for |
|---|---|---|
| `ONCE_NETWORK` | `aevum` | Always (the default, set it anyway) |
| `RELAYER_PK` | the testnet relayer key (gas only) | `POST /obligations/settle`, `/metered/open`, the pay page relay, the SMS mock. Without it the site is read-only and relays return 503 |
| `ATTESTOR_MLDSA_SEED` | the attestor's ML-DSA seed | ML-DSA-signed receipts and `attestorSignature` on `/verify` |
| `ONCE_DATA_DIR` | `/tmp/once-data` | Veil envelope uploads (`/tmp` is the only writable path; it is wiped between instances, so uploads there are temporary) |
| `LLM_API_KEY` | optional | AI document reading; without it the app shows the manual form |
| `NEXT_PUBLIC_ATTESTOR_PK_HASH` | optional, the attestor key hash | Pins the attestor key on the receipt page |
| `NEXT_PUBLIC_DEMO_NGN_PER_USD` | optional | Naira display, labelled "illustrative rate"; leave unset to keep it off |

**Current deploy (2026-12-11):** the owner chose to set the `NEXT_PUBLIC_DEMO_*` testnet keys on once-plus.vercel.app so visitors can click through every role. No deployer or admin key is among them. Rotate these wallets after judging.

**Default advice: do not set any `NEXT_PUBLIC_DEMO_*_PK` variable on a public deploy.** `NEXT_PUBLIC_` values are built into the JavaScript every visitor downloads, so anyone could take those wallets' testnet funds. Without them the dashboard is read-only for the demo panels; the public verify page, the pay page (with the visitor's own wallet), receipts, `/proof` and `/recipes` all work.

The relayer key on a public site can be spent on gas by anyone who sends valid relays (it can never move user funds: the contracts re-derive every nonce). Keep only a small tQDAY balance on it. The relay routes are rate-limited per IP (6 per minute), per serverless instance.

## 3. Deploy and check

After the first deploy, open:

- `/api/v1/health`: `"network":"aevum"`, the v3 contract addresses and the relayer address (null if `RELAYER_PK` is unset).
- `/verify/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b`: BL4471, state `Settled`.
- `/proof`: 5 completed runs.
- `/recipes`: metered, shared purchasing and milestones, each with its live state.

## Limits on Vercel

- Serverless memory: the SMS mock keeps partial frame sets in memory, so frames from one sender must reach the same instance. Fine for a demo, not for production.
- The finality watcher and the webhook indexer are long-running processes and do not run on Vercel. Run them on any machine with `pnpm --filter @once/tools exec tsx finality/watch.ts <txHash>` and the indexer package.

## Optional: SMS relay through a free Twilio trial number

1. Create a Twilio trial account and claim its free number (you do this; it needs your sign-up).
2. In Vercel set `TWILIO_AUTH_TOKEN` (from the Twilio console) and `TWILIO_WEBHOOK_URL` = `https://<your-domain>/api/v1/sms/inbound`.
3. In Twilio, set the number's "A message comes in" webhook to that URL (HTTP POST).

Trial accounts only exchange SMS with numbers you verify in Twilio. Without these variables the route runs the labelled mock gateway.
