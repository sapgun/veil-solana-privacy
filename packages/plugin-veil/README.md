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

## The SAK install situation — resolved 2026-11-29

`solana-agent-kit` is a **peerDependency** (`^2.0.10`) and is also
installed as a **devDependency** (`2.0.10`, user explicitly approved
install/use 2026-11-29 22:20 KST after an earlier execution-risk
check had blocked the install). Runtime verification lives in
`scripts/sak-agent-run.mjs` — a real SAK agent (`SolanaAgentKit`
with a throwaway, unfunded wallet) + `createLangchainTools` +
`createReactAgent` (`@langchain/langgraph` 0.2.74), dryRun only.
Run it with `node scripts/sak-agent-run.mjs` (after building the
SDK and plugin). Verified 2026-11-29: 9/9 checks — 3 actions
registered, 3 tools converted (names match, all schemas
`ZodObject`), agent loop ran 4 tool calls: persona created
(SAKAGENT, no seed returned), 0.01 SOL dryRun blocked by the
0.005 SOL per-tx cap, 0.001 SOL dryRun passed policy, demo receipt
verified offline (chainChecks notRun). Payer balance unchanged
(2.4061644 SOL), zero chain activity.

## LangChain compatibility — verified at runtime (0.3.x)

- With SAK's pinned stack (`@langchain/core` 0.3.80, zod 3.25.76,
  `@solana/web3.js` 1.99.0): `createLangchainTools` executes and
  returns `DynamicStructuredTool`s; the agent loop runs them.
- With `@langchain/core` 1.x: **not compatible out of the box.**
  (1) SAK's dependency range `^0.3.44` excludes 1.x, so npm installs
  a second copy of core 0.3.x next to the agent's 1.x.
  (2) Core 1.x ships zod v4 (`zod ^4.6.6`); SAK's
  `transformToZodObject` instanceof-checks the schema against zod
  v3's `ZodObject` — a zod v4 schema fails that check outright.
  (3) A 1.x agent receiving 0.3.x `DynamicStructuredTool` instances
  is untested. **Pin the agent to `@langchain/core` 0.3.x** (and a
  matching LangGraph) **or patch/fork SAK's langchain adapter.**
- Scripted-model caveat: `BaseChatModel` in `@langchain/core`
  0.3.x declares `bindTools` as OPTIONAL and does not implement
  it — `createReactAgent` requires it. The run script's model
  implements `bindTools` as `this.bind({ tools, ...kwargs })`.
  Real LLM chat models (e.g. ChatOpenAI) implement `bindTools`
  natively, so this only matters for custom/scripted models.
- The agent's "model" in `sak-agent-run.mjs` is deterministic and
  scripted (no LLM key is provisioned for this step): it picks the
  next tool call from the tool results. The agent machinery (tool
  binding, invocation, observation loop) and the VEIL handlers are
  real; autonomous LLM reasoning is NOT what this step verifies.
  A real-LLM run is a later step.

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
