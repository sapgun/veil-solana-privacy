# @veil/sdk

VEIL SDK — consent-based private payments on Solana (devnet prototype).
Extracted from the demo app's `lib/veil-sdk/` on 2026-11-29 (Stage D,
solana-agent-kit integration step 1).

## Extraction form: in-repo npm workspace package

`packages/veil-sdk/` inside the private `veil-product` repo — NOT a
separate repo, NOT published to npm (yet). Reasons:

- The repo is private and the SDK has one consumer so far (the demo app
  + the SAK plugin in `packages/plugin-veil/`). A separate repo would add
  versioning and publish overhead for no user yet.
- The workspace keeps app + SDK in one versioning unit: one commit moves
  both, `next build` breaks loudly if the SDK shape drifts.
- Publishing to npm is a later step, once an external consumer outside
  this repo needs it. The package is already shaped for it (three
  entries, `exports` map, `engines: node >= 20`).

## Build

`tsc` (already a devDependency of the app — no new build tool was
installed). NodeNext ESM, so every relative import carries a `.js`
extension in source. `npm run build` in this package (or
`npm run build -w @veil/sdk` from the repo root) emits `dist/` (JS +
`.d.ts`). `dist/` is gitignored; the app's `build` script builds the
SDK first, so Vercel gets a fresh `dist` on every deploy.

## Entries

| Entry | For | Factory |
| --- | --- | --- |
| `@veil/sdk` | anywhere (core, pure) | types, policy checks, link records, errors, payload signing |
| `@veil/sdk/browser` | browser | `createVeilClient` — personas, policy, links, x402 |
| `@veil/sdk/server` | Node only | `createVeilServerClient` — payments, audit, policy, x402Server |

The root entry is core-only on purpose: importing it must never pull
`node:fs` or the WASM keypair chunk into a browser bundle.

## Env contract (server entry only)

- `HELIUS_API_KEY` **or** `DEVNET_RPC_URL` — the devnet RPC. One of
  them must be set, or the client throws `set HELIUS_API_KEY or
  DEVNET_RPC_URL`.
- `DEVNET_PAYER_KEYPAIR_JSON` — the demo payer keypair as JSON (the
  supported path). Fallback: `DEVNET_PAYER_KEYPAIR` (path to a keypair
  file), then the repo-local `payer.json` dev fallback. On a server
  without a key configured, calls throw the plain message `the demo
  server has no payer key configured (set DEVNET_PAYER_KEYPAIR_JSON)` —
  never a local absolute path.
- Network is devnet only. `createVeilServerClient({ network })` throws
  for anything else.

## What did NOT move

- `lib/rings.ts` stays in the app: `/api/run` and `/api/sync` (frozen
  demo loop) import it, and the fixed demo amounts (0.01 / 0.003 SOL)
  live there. The SDK derives the payer address from the server key
  instead of importing the constant.
- `lib/spr-direct.ts` (fixed demo loop) and `lib/confidential-token.ts`
  (Token-2022 demo) stay in the app, untouched.

## Honest limits (same as the thin slice)

- Caps are app-layer enforced: `enforcement` is
  `"app-layer-prototype"`, UI label `Prototype — app-layer enforced`.
  Nothing is proof-enforced until Custom Rings land.
- `ServerPayerSigner` is the custodial demo path: the server holds the
  demo key. Label it "custodial demo" wherever it is used.
- Not a mixer: the seller always decrypts the amount to verify a
  payment. A payment whose amount the seller cannot verify is refused.
