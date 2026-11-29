# @veil/plugin-veil

VEIL actions for solana-agent-kit (SAK) — devnet prototype. Three
actions, SAK plugin form (`{ name, methods, actions, initialize }`):

| Action | Does | Chain? |
| --- | --- | --- |
| `VEIL_CREATE_PERSONA` | Mint one API agent persona (fresh Ed25519 seed + ShieldedKeypair, caps included) | No — local keygen only |
| `VEIL_PRIVATE_PAY` | One confidential transfer from a persona to the demo seller | Only when `dryRun: false` (default true). Policy check runs first and blocks over-cap payments before any chain call |
| `VEIL_CHECK_RECEIPT` | Verify a payment receipt (seller-decrypted amount == price, link record) | Only when `dryRun: false`. Dry run checks everything verifiable offline |

## Use

```ts
import { SolanaAgentKit } from "solana-agent-kit";
import { veilPlugin } from "@veil/plugin-veil";

const agent = new SolanaAgentKit(wallet, rpcUrl, {});
agent.use(veilPlugin);
```

LangChain tools: `createLangchainTools(agent, veilPlugin.actions)`
(SAK's own adapter; see the compatibility note below).

## The SAK install situation — read this

`solana-agent-kit` is a **peerDependency** (`^2.0.10`), NOT installed
in this repo. The SAK install in this environment failed an
execution-risk check, so this package was built and verified WITHOUT
importing, installing, or running SAK: the Action/Plugin types in
`src/types.ts` are structural stand-ins written from SAK 2.0.10's
published type declarations, and the dryRun harness calls the action
handlers directly. **Before anyone runs this plugin inside a real SAK
agent, the user must explicitly approve installing/using
solana-agent-kit.** Until then, treat the SAK wiring as
code-complete-but-not-runtime-verified.

## LangChain compatibility — verified at code level, not executed

- With SAK's pinned stack (`@langchain/core ^0.3.44`, zod v3):
  conversion works by construction. SAK's `createLangchainTools`
  wraps each action with `tool()` from `@langchain/core/tools`,
  requires the schema to be a `ZodObject` (these schemas are), and
  JSON-stringifies handler results. Max 128 actions (3 here).
- With `@langchain/core` 1.x: **not compatible out of the box.**
  (1) SAK's dependency range `^0.3.44` excludes 1.x, so npm installs
  a second copy of core 0.3.x next to the agent's 1.x.
  (2) Core 1.x ships zod v4 (`zod ^4.6.6`); SAK's
  `transformToZodObject` instanceof-checks the schema against zod
  v3's `ZodObject` — a zod v4 schema fails that check outright.
  (3) A 1.x agent receiving 0.3.x `DynamicStructuredTool` instances
  is untested. **Pin the agent to `@langchain/core` 0.3.x** (and a
  matching LangGraph) **or patch/fork SAK's langchain adapter.**
  Runtime execution of `createLangchainTools` was not possible here
  (see the install note above).

## Env contract (server side)

Same as `@veil/sdk/server`: `HELIUS_API_KEY` or `DEVNET_RPC_URL`,
plus `DEVNET_PAYER_KEYPAIR_JSON` (or the `payer.json` dev fallback)
for the demo payer key. Dry runs need no env at all except the
payer key when the harness signs the DAILY side of a link record
offline (local file read, no chain call). Network is devnet only.

## Honest limits

- Personas live in an in-memory registry for the life of the host
  process. A restart loses them; there is no persona database yet.
  The browser equivalent is localStorage.
- Caps are app-layer enforced: `Prototype — app-layer enforced`.
- The server holds persona seeds in this demo (custodial demo).
  Handlers never return a seed.
- `payments.pay` in the SDK takes a transfer and sends it; the
  policy check + dryRun short-circuit live in the `VEIL_PRIVATE_PAY`
  handler, which composes `client.policy.check` before
  `client.payments.pay`. (The brief's `pay({ amountLamports, dryRun })`
  signature does not exist in the SDK.)
- Live payment and live receipt-check paths exist in code but were
  NEVER executed in this step. A live payment needs a separate user
  approval per payment.
