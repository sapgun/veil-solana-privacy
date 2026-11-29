# VEIL Private Pay — Confidential Solana Payments

> Private Solana payments with auditor and viewing-key control.
> **Unlink by Default. Link by Consent.**
>
> Dev3pack 2026 submission — Solana devnet only. Research prototype, not production anonymity.

**One-line pitch:** VEIL Private Pay lets one person pay on Solana without publishing the amount — private by default, linkable by consent through an auditor key.

## Baseline vs new work

### BASELINE — Sept–Oct 2026 (Midnight VEIL, existing project)

- VEIL on Midnight: consent-based private payments. Compact circuits
  (`enroll`, `authorize`, `linkSelected`, `revoke`, `authorizeWithPolicy`),
  real proof generation/verification via the official proof server, 29 tests passing.
- Live landing + mockup at https://veil-sigma-lilac.vercel.app/
- Source: https://github.com/sapgun/VEIL (public, main)
- The Midnight proofs are **not** Solana proofs, and nothing from September is
  claimed as November work.

### NEW WORK — 2026-11-27–29 (this repo, built for Dev3pack)

- VEIL extended to Solana via **Helius Privacy Rings** (shielded pool:
  UTXO notes + Groth16 proofs — this is **not** Monero-style ring signatures).
- Landing page `/` + demo app `/app`.
- Server-side API routes (`/api/status`, `/api/run`, `/api/sync`) call
  `@heliuslabs/spr` directly — the same deposit → confidential transfer →
  withdraw flow as the Helius example scripts, but with no pnpm, no spike
  checkout and no shell-out, so the loop executes on Vercel serverless as
  well as locally. The Helius key and payer key stay server-side only
  (payer key via `DEVNET_PAYER_KEYPAIR_JSON` env on Vercel, file path
  locally). If the server env is missing either key, the routes fail fast
  with an honest message instead of hanging; they still show the real
  balance and the past real transactions below.
- Demo loop: deposit 0.01 SOL → confidential transfer 0.003 SOL → withdraw
  0.003 SOL, with a split "public explorer view (amount ???)" vs "my view
  (decrypted balance)".
- **Demo mode:** until the devnet payer is funded, the app shows clearly
  labelled simulated steps and makes no on-chain call. The payer was funded
  on 2026-11-29 and the loop ran for real (transactions below). Nothing here
  fakes a transaction.

## Stack

Next.js 15 (App Router) + React 19 + TypeScript, plain CSS.
Helius Privacy Rings: `@heliuslabs/spr 0.9.0-alpha` (example client),
`@solana/kit`, Solana devnet.

## Run locally

```bash
cd veil-solana-privacy
npm install
cp .env.example .env.local   # then fill in your own values
npm run dev                  # http://localhost:3000
```

`.env.local` (never commit — gitignored):

```
HELIUS_API_KEY=<your Helius API key>
DEVNET_RPC_URL=https://devnet.helius-rpc.com/?api-key=<your Helius API key>
DEVNET_PAYER_KEYPAIR=/absolute/path/to/devnet-only-payer.json
# On Vercel, set DEVNET_PAYER_KEYPAIR_JSON instead (the payer.json
# contents as a single-line JSON string) — no file path exists serverless.
```

Fund the devnet payer (needs ≥ 0.2 SOL) at https://faucet.solana.com/
or an alternative faucet. Devnet only — never use a mainnet wallet or key.

## Deployed URL

https://veil-solana-privacy.vercel.app/

## On-chain

- Network: Solana **devnet**
- Rings shielded-pool program: `ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW`
- Devnet payer: `4ReyXcbLd23LC9wW9576kxeU5hzJEJQk2aMiQp16dLhv`
- Real devnet transactions from the 2026-11-29 local run (register → deposit
  → confidential transfer → withdraw):
  - Register private wallet: https://explorer.solana.com/tx/FzA6VSpdXvVRfUG5qWANxaT5gFTXbycFVsJ57zzfv3ZcZXSQCE1ZKw9hAZaYXv48F3jjaa6BJDskP49gng5jr6Q?cluster=devnet
  - Deposit 0.01 SOL: https://explorer.solana.com/tx/7yUoq1QR4fhP2i2WuXnvoSVzhW8VXpbrdX4R5gQtWvHaqTmNamaoUNBzFS6tc7FtFQRbBKmhQvz7mgnS4W8Ta3J?cluster=devnet
  - Confidential transfer 0.003 SOL: https://explorer.solana.com/tx/3cCf9FhFzWowdK5NeViK3vSQJw6P2AkfhRVxA6rCNz8p8GKdSYmajofBA1X5wzJwFweKxZt346CF92saC8C1ya3B?cluster=devnet
  - Withdraw 0.003 SOL: https://explorer.solana.com/tx/F3kPXdVPSa9HV4QJtLWGbEmkc3SjpdCw9KtmNdamJFmf5pXuGnJD8tVdfJe38Uekr4FjbyMSNCPdGHTDEsZC6r8?cluster=devnet
  - Caveat: the deposit / transfer signatures were identified by execution
    order plus the payer address's signature history, not individually
    parsed from the script output — verify them against the Explorer links
    above, not from this README's say-so.
- Direct-execution verification runs (same loop, called via `@heliuslabs/spr`
  directly — no example scripts). All three signatures of each run were
  verified against the Helius devnet RPC (FOUND, `err: null`):
  - Local run, 2026-11-29 ~14:00 KST (slots 527472970 → 527472988 →
    527473000): deposit https://explorer.solana.com/tx/Q4co9wwnn5C3qQkRnSMfAkAHozmK2KWAy7eYb2jABvruSC23S2WGGRqtfBdUUFRyYftPchfjqYYYs3NwSdn4EKT?cluster=devnet, transfer https://explorer.solana.com/tx/23AdZfKqPhgocELiKdhXCi19yhPFEM5xCmKVKAYY1EtsU8o2Nfvnjbv2nveECxqmLKf7edM73tq2Avg9gdbx44JX?cluster=devnet, withdraw https://explorer.solana.com/tx/5gS4qS8W8gJVMcCs7pFvkGdpi5KPEf9yF7vCzNfD87tHbCRKrYa5cgyJnQ43hPAizjQYg4iKDJ1mxuL7cecUPAzP?cluster=devnet
  - Vercel Preview run, 2026-11-29 ~14:08 KST (slots 527475006 → 527475018
    → 527475029, 11.1s server-side): deposit https://explorer.solana.com/tx/43tPSkaY39aVEqrqyru381Bgv68y8zmdaUb6zy9TftHyWeonR3ktToidScyZ3cpZ1r5pCVk5oZezYp8yi34gffVW?cluster=devnet, transfer https://explorer.solana.com/tx/XeavG8thCQQncasZAXdMpaEyVKBuurzAG4g4ZLBUZto2cRjVnp9Yrb6rk5J1iDbdt4bBqL4QLV1f7CQuS4RUL3B?cluster=devnet, withdraw https://explorer.solana.com/tx/5NQBaVsiSKMnmDU6gqSHcnx577jTVPWmfeBA14Z9HKz48CkUcLdwbkgGUfKzHw9Vvw11u1keJffgU5rHAhLDjTy4?cluster=devnet

## Live-site execution

The deployed site executes the Rings loop directly on the server
(`/api/run`, `/api/sync`) when the server env is configured
(`HELIUS_API_KEY` / `DEVNET_RPC_URL` + `DEVNET_PAYER_KEYPAIR_JSON` on
Vercel). Verified on the Vercel Preview deployment (see the Preview run
above). If the env is missing, the routes fail fast with an honest message
instead of hanging — they still show the real balance and the past real
transactions.

## Honest limitations

- Research prototype, **not production anonymity**.
- Built on the Helius `privacy-ring-examples` code, which its README marks
  not for production and unaudited. Its escrow/swap programs prove with
  insecure test keys derived from a fixed public seed — anyone can forge those
  proofs. Do not use with real funds.
- `@heliuslabs/spr` latest release is `0.9.0-alpha`; no release matching the
  deployed 1.0 shielded-pool program exists yet. The basic deposit / transfer /
  withdraw examples do not use the two 1.0 changes (per-tree fee defaults,
  user-registry `update_keys`), so they are expected to work. The loop ran
  for real on devnet on 2026-11-29 (transactions above), which exercised the
  Helius RPC + prover + indexer path end to end.
- The loop executes directly on the server when the env is configured (see
  "Live-site execution" above); without the server env it fails fast and
  shows the real balance and past transactions only.
- Anonymity set is the shielded pool's current users — small on devnet.
- VEIL is **not a mixer** and **not a KYC/AML bypass**. Confidential amounts
  with auditor/viewing-key control is the point: private by default, linkable
  by consent.
- The Midnight proof flow and the Solana Rings flow are separate; a valid
  Midnight proof does not authorize or constrain a Solana transaction.

## Team

sapgun — https://github.com/sapgun
