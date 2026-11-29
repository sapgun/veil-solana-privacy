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
  The real-LLM run lives in `scripts/sak-agent-gemini-run.mjs`
  (see below).

## Real-LLM run — Gemini 4 Hydrogen (blocked by provider 503, 2026-11-30)

`scripts/sak-agent-gemini-run.mjs` swaps the scripted model for a real
`ChatGoogleGenerativeAI` (`gemini-4-hydrogen`, temperature 0, no
retries) driving the same 3 tools in the same SAK + LangChain loop,
dryRun only. The script structurally cannot send a live payment: the
`VEIL_PRIVATE_PAY` tool is wrapped so any `dryRun:false` call is forced
back to `dryRun:true` and the intervention is logged.

- Install (2026-11-30): `@langchain/google-genai` **0.1.12** (latest
  0.1.x; the 2.x line needs core 1.x, which SAK rejects) as a
  devDependency, with `@google/generative-ai` 0.24.1. No version
  conflict — core stays 0.3.80, zod stays 3.25.76, single deduped
  core copy.
- Key: `GEMINI_API_KEY` env, set by the caller from the `custom.gemini`
  dynamic-credentials surrogate (`hsurr:...`); Sentinel swaps it for
  the real key on egress to `generativelanguage.googleapis.com`. The
  real key is never printed, logged, or written to a file. Smoke-tested
  2026-11-30: plain `generateContent` via the same path returned
  `GEMINI_HYDROGEN_OK`.
- Schema sanitizer (measured): the Gemini API's function-declaration
  Schema is a restricted JSON Schema subset. The first agent call
  failed with HTTP 400: zod `.positive()` converts to
  `exclusiveMinimum` (rejected) and the link-record `revokedAt`
  `.nullable()` converts to a type array `["number","null"]`
  (rejected). The script sanitizes a COPY of each tool schema before
  binding (exclusive min on an integer -> `min(value+1)`, identical
  values; `.nullable()` dropped — the model must omit the field; the
  handler still accepts null). The plugin's canonical schemas are
  untouched. A pre-flight check asserts the sanitized JSON Schema
  contains no `exclusiveMinimum` and no type arrays (3/3 PASS).
- **Blocked 2026-11-30 ~00:40 KST: `gemini-4-hydrogen` answered HTTP
  503 "currently experiencing high demand" on the first LLM call,
  twice in a row (one retry after 60s, same 503). Stopped — no
  further retries, no model switch (the other Gemini 4 models have
  no free tier; switching to dodge a transient capacity error would
  spend paid quota without approval). The full autonomous run
  (persona -> over-cap block -> 0.001 SOL dryRun -> offline receipt)
  has NOT run yet. Re-run the script later when Hydrogen capacity
  recovers: `GEMINI_API_KEY=$(python3 -c "...dynamic_credential_entry('custom.gemini')['surrogate']...") node scripts/sak-agent-gemini-run.mjs`
  (after `npm run build -w @veil/sdk -w @veil/plugin-veil`). Payer
  balance unchanged through the blocked attempts (5.6327718 SOL),
  zero chain activity.

## MCP server (stdio) — 2026-11-30

`src/mcp-server.ts` exposes the same 3 actions as MCP tools over
stdio, via `@solana-agent-kit/adapter-mcp` 2.0.7
(`createMcpServer` / `startMcpServer`). Any MCP client (Claude
Desktop, Cursor, Cline, ...) can call them. Entry: `node
packages/plugin-veil/dist/mcp-server.js`, or `npm run mcp -w
@veil/plugin-veil`. The package also declares a `veil-mcp` bin
(`./dist/mcp-server.js`).

```jsonc
// Claude Desktop config example (mcpServers):
{
  "veil-mcp": {
    "command": "node",
    "args": ["/absolute/path/to/veil-solana-privacy/packages/plugin-veil/dist/mcp-server.js"]
  }
}
```

The server loads the repo-root `.env.local` itself (HELIUS_API_KEY /
DEVNET_RPC_URL / DEVNET_PAYER_KEYPAIR, same loader as
`scripts/*.mjs`, values never printed). The SAK agent instance it
passes to the adapter is a throwaway unfunded wallet — the VEIL
handlers never use it.

**Dry-run only, by construction.** `VEIL_PRIVATE_PAY` and
`VEIL_CHECK_RECEIPT` are wrapped before the adapter sees them: a
`dryRun:false` input is refused in-band (`{ ok:false, error:
"...runs dryRun only..." }`, no chain call, no funds moved) and any
other input is forced to `dryRun:true`. `VEIL_CREATE_PERSONA` is
local-only and passes through unchanged. There is no live path
through this server at all — the guard sits in front of the
handlers, not in a prompt. stdio rule: nothing but MCP JSON-RPC
goes to stdout; diagnostics go to stderr.

**Verification:** `scripts/mcp-smoke.mjs` (`npm run mcp:smoke -w
@veil/plugin-veil`) speaks real JSON-RPC over stdio — **8/8 PASS**
2026-11-30: `initialize` (serverInfo `veil-mcp`), `tools/list`
(exactly the 3 tools), create persona (ok, no seed), 0.01 SOL
dryRun blocked by the per-tx cap, 0.001 SOL dryRun passed policy,
`dryRun:false` refused by the guard, receipt dryRun verified
offline (signature valid, amount == price, chainChecks notRun).
Regressions clean the same day: plugin dryRun 27/27,
`sak-agent-run.mjs` 9/9, `next build` passes.

**Compatibility notes (measured, not assumed):**
- adapter-mcp 2.0.7 installed with no conflicts: SAK 2.0.10 (plugin
  level), `@modelcontextprotocol/sdk` 1.32.2 (adapter wants
  `^1.7.0`), single deduped zod 3.25.76. The adapter bundles its
  own nested `solana-agent-kit@2.0.9` (its exact dependency) next
  to the plugin's 2.0.10 — two copies coexist; the server casts
  the agent instance to the adapter's expected type because the two
  `SolanaAgentKit` classes have separate private `plugins`
  declarations (TS rejects the 2.0.10 instance otherwise). At
  runtime the adapter only passes the instance through to
  `action.handler()`, which ignores it.
- **ZodOptional quirk (adapter bug, worked around in
  `mcp-server.ts`, plugin schemas untouched):** adapter-mcp's
  `zodToMCPShape` unwraps top-level `ZodOptional` fields before
  handing the shape to the MCP SDK, so the SDK sees bare
  `ZodString`/`ZodNumber` and rejects a call that omits them
  (`Required at personaAddress`). `ZodDefault` fields survive,
  which is why create-persona / private-pay worked. The server
  rewrites each top-level `ZodOptional` field as
  `z.union([inner, z.undefined()])` — the adapter does not unwrap
  unions, the union `isOptional()` is true, and a missing key
  parses to absent, so the real handler re-parses it as
  `undefined` (identical behaviour). This bit
  `VEIL_CHECK_RECEIPT` (five optional fields); nested optionals
  inside `linkRecord` are unaffected.
- **Unverified:** a real MCP client connection (Claude Desktop,
  Cursor, Cline). Only the JSON-RPC smoke test ran here.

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
- Live payment and live receipt-check paths exist in code and WERE
  executed once, in step 3 (`scripts/sak-agent-live-run.mjs`,
  2026-11-29 23:45 KST, tx `3pFMW6ZC...`, exactly one 0.001 SOL live
  payment with separate user approval, seller decrypted exactly
  0.001 SOL). A live payment needs a separate user approval per
  payment. The Gemini script in this step is dryRun-only by
  construction (see the guard above).
