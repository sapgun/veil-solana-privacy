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

## Publishing to npm — ready, not yet published (2026-11-30)

Package prep is done; the actual publish is a separate step because
this environment is not logged in to npm (`npm whoami` -> ENEEDAUTH).

- **Name check (2026-11-30):** `npm view @veil/sdk` -> 404, the name
  is free. The `@veil` scope itself is unclaimed (registry org
  endpoint `/-/org/veil` -> 404), so the first publish creates the
  scope. Alternatives if the scope is taken by the time of publish
  (both also 404 on 2026-11-30, suggestions only — the package name
  was NOT changed): unscoped `veil-sdk`, or `@sapgun/veil-sdk`.
- **package.json prep done:** `"private": true` removed; `files:
  ["dist"]` (README + package.json are always included by npm);
  `repository` (git URL + `packages/veil-sdk` directory), `homepage`,
  `keywords`, and `publishConfig: { "access": "public" }` — a new
  scoped package defaults to restricted (private) without it.
  Version stays **0.1.0** (no bump without a user decision).
- **Dry-run verification (2026-11-30):** `npm pack --dry-run` ->
  **42 files, 40.1 kB tarball, 140.0 kB unpacked**, shasum
  `2ce0cf313c698bd3640cb555972f6116ad3544ba` — README.md +
  package.json + 40 `dist/` files (JS + `.d.ts`). **No secrets in
  the tarball**: zero matches for `payer.json`, `.env`,
  `node_modules`, `.git`.
- **Open before the real publish (user's call):**
  1. **License.** The repo has NO `LICENSE` file and no `license`
     field anywhere — none was invented here. Pick one (MIT or
     Apache-2.0), add the `LICENSE` file at the repo root and the
     `"license"` field to this package.json before publishing.
  2. **npm login.** `npm login` (or `npm adduser`) on the user's
     machine, or an npm token with publish permission for the `@veil`
     scope. This environment has no npm credentials and none were
     created.
- **Publish commands (after login + license):**
  ```sh
  npm run build -w @veil/sdk
  npm publish -w @veil/sdk        # publishConfig already sets access: public
  ```
  Verify after: `npm view @veil/sdk version` should print `0.1.0`.
  `@veil/plugin-veil` is NOT publish-prepped (still `"private":
  true`) — it needs the same treatment when its turn comes.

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

## Wallet: WalletAdapterSigner (Stage D, 2026-11-30)

The third `VeilSigner` — the user's connected wallet over the Solana
Wallet Standard (`@wallet-standard/app` + `@solana/wallet-standard-features`
1.5.0, `@wallet-standard/core` 1.1.2). Supported: Phantom, Solflare,
Backpack (all three register over the Wallet Standard; the adapter never
special-cases a wallet by name). The wallet signs inside itself — the
seed never enters this code, never reaches the server, and is never
stored.

```ts
import { connectWallet, getRegisteredWallets, supportsVeilWallet } from "@veil/sdk/browser";

const wallets = getRegisteredWallets().filter(supportsVeilWallet);
const signer = await connectWallet(wallets[0]); // VeilSigner at the wallet address
```

What the wallet signs:
- **Link consent records** — the DAILY side. In `/app`, a connected
  wallet replaces the `/api/link-sign` call: the record's `personaA`
  becomes the wallet address and `sigA` comes from
  `signRecordHashWithSigner`. The record verifies against the wallet
  address and carries `WALLET_LINK_NOTE` instead of the custodial note.
- **x402 payment payloads** — pass `signer` to `fetchWithVeilPayment`
  and the payload signature verifies against the wallet address on the
  server. The policy check (`canSpend`) runs BEFORE any wallet signing
  in both paths, and it is signer-agnostic: the signer never changes
  what a persona is allowed to spend.
- `signer.kitSigner` is a `@solana/kit` `TransactionPartialSigner`
  bridge, for the fee-payer step that follows the DAILY key migration.

What the wallet does NOT do yet (honest limit): shielded fund
movement still runs on the custodial demo server. A Rings transfer
needs the shielded keypair, and deriving one from a wallet without
handing the seed to the server needs a seed-derivation design decision
plus browser-side proving (design §3.4 step 3). Until then the wallet
authorizes, the demo server moves the funds, and the `/app` UI says so.
Connecting a wallet is optional — the demo runs without one.

Verification (no real wallet in this environment):
`packages/veil-sdk/scripts/wallet-harness.mjs` — 14 checks against a
mock Wallet Standard wallet (a real noble Ed25519 keypair behind the
standard feature shapes): adapter shape, signMessage/signTransaction
signatures verify, a wallet that modifies the signed message is
caught, the kit bridge signs a real compiled message, a wallet-signed
link record and x402 payload verify, and the policy check blocks an
over-cap payment before any wallet signing. Run it with
`node packages/veil-sdk/scripts/wallet-harness.mjs` after building the
SDK. A real Phantom/Solflare/Backpack signature is UNVERIFIED — it can
only be checked on a phone with a wallet installed.

## Honest limits (same as the thin slice)

- Caps are app-layer enforced: `enforcement` is
  `"app-layer-prototype"`, UI label `Prototype — app-layer enforced`.
  Nothing is proof-enforced until Custom Rings land.
- `ServerPayerSigner` is the custodial demo path: the server holds the
  demo key. Label it "custodial demo" wherever it is used.
- Not a mixer: the seller always decrypts the amount to verify a
  payment. A payment whose amount the seller cannot verify is refused.
