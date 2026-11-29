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
- Server-side API routes (`/api/status`, `/api/run`, `/api/sync`) call the
  Helius Rings example scripts (`deposit_transfer_withdraw.ts`,
  `sync_balance.ts`) with the Helius key kept server-side only — when the
  server has the local spike checkout. A hosted deployment without it
  (e.g. Vercel serverless) detects that up front and fails fast with an
  honest message instead of hanging; it still shows the real balance and
  the past real transactions below.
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
SPIKE_DIR=/absolute/path/to/dev3pack-veil-solana-spike   # optional; default is the spike dir used during the hackathon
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

## Live-site limitation

The deployed site at https://veil-solana-privacy.vercel.app/ shows the real
devnet balance (`/api/status`) and the past real transactions above, but it
does **not** execute new Rings runs: the Helius example scripts and pnpm do
not exist in the Vercel serverless runtime. Pressing Run there returns
within seconds with an honest message saying so. To execute the loop,
clone this repo and follow "Run locally" below — the same buttons then run
the real flow.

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
- The hosted site does not execute new runs (see "Live-site limitation"
  above) — it shows the real balance and past transactions only.
- Anonymity set is the shielded pool's current users — small on devnet.
- VEIL is **not a mixer** and **not a KYC/AML bypass**. Confidential amounts
  with auditor/viewing-key control is the point: private by default, linkable
  by consent.
- The Midnight proof flow and the Solana Rings flow are separate; a valid
  Midnight proof does not authorize or constrain a Solana transaction.

## Team

sapgun — https://github.com/sapgun
