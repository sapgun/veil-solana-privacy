#!/usr/bin/env node
// @veil/plugin-veil — VEIL MCP server (stdio).
//
// Exposes the 3 VEIL SAK actions (VEIL_CREATE_PERSONA, VEIL_PRIVATE_PAY,
// VEIL_CHECK_RECEIPT) as MCP tools via @solana-agent-kit/adapter-mcp
// (createMcpServer / startMcpServer, stdio transport). Any MCP client
// (Claude Desktop, Cursor, Cline, ...) can then call them.
//
// DRY-RUN ONLY — this server never moves funds and never reads the
// chain for a live verification:
//   - VEIL_PRIVATE_PAY with dryRun:false is REFUSED (ok:false, no chain
//     call). dryRun:true (or omitted) is forced before the handler.
//   - VEIL_CHECK_RECEIPT with dryRun:false is REFUSED the same way
//     (the live path reads the chain + seller decryption).
//   - VEIL_CREATE_PERSONA is local-only (fresh keypair, no chain call)
//     and passes through unchanged.
// A live payment through the MCP server is not possible by design —
// the guard sits in front of the handlers, not in the model prompt.
//
// The SAK agent instance is a throwaway: an unfunded KeypairWallet the
// VEIL handlers never use (all VEIL calls go through @veil/sdk). The
// adapter only passes the instance through to action.handler().
//
// stdio transport rule: NOTHING may be written to stdout except MCP
// JSON-RPC. All diagnostics go to stderr (console.error).
//
// Usage (from the repo root, after building the workspace):
//   npm run build -w @veil/sdk -w @veil/plugin-veil
//   node packages/plugin-veil/dist/mcp-server.js
//   # or: npm run mcp -w @veil/plugin-veil
// Claude Desktop config example (see packages/plugin-veil/README.md).
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { z } from "zod";
import { startMcpServer } from "@solana-agent-kit/adapter-mcp";
import { Keypair } from "@solana/web3.js";
import { KeypairWallet, SolanaAgentKit } from "solana-agent-kit";
import { veilActions } from "./actions/index.js";
import type { VeilAction } from "./types.js";

const VERSION = "0.1.0";

// --- env: load the repo-root .env.local (HELIUS_API_KEY /
// DEVNET_RPC_URL / DEVNET_PAYER_KEYPAIR) without printing values.
// The MCP server runs from packages/plugin-veil/dist/, so the repo
// root is three levels up — same layout as scripts/*.mjs.
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const envFile = join(root, ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

/**
 * Wrap an action so the MCP path can only run it dry. A dryRun:false
 * input is refused in-band ({ ok:false }) instead of being silently
 * rewritten — the caller must ask again with dryRun:true.
 */
function wrapDryRunOnly(action: VeilAction): VeilAction {
  return {
    ...action,
    handler: async (agent, input) => {
      if (input.dryRun === false) {
        return {
          ok: false,
          error:
            `Live execution is disabled on the VEIL MCP server — ` +
            `${action.name} runs dryRun only. Call again with dryRun:true.`,
        };
      }
      return action.handler(agent, { ...input, dryRun: true });
    },
  };
}

const DRY_RUN_ONLY = new Set(["VEIL_PRIVATE_PAY", "VEIL_CHECK_RECEIPT"]);

/**
 * Adapter quirk workaround (verified 2026-11-30): adapter-mcp's
 * zodToMCPShape UNWRAPS top-level ZodOptional fields before handing
 * the shape to the MCP SDK, so the SDK sees bare ZodString/ZodNumber
 * and rejects a call that omits them ("Required at personaAddress").
 * ZodDefault fields survive (the adapter only unwraps ZodOptional),
 * which is why VEIL_CREATE_PERSONA / VEIL_PRIVATE_PAY worked.
 *
 * Fix, MCP layer only (the plugin's own Action schemas are untouched):
 * rewrite each top-level ZodOptional field as z.union([inner,
 * z.undefined()]) — the adapter does not unwrap unions, and the union
 * isOptional() is true (zod v3's isOptional is behavioural:
 * safeParse(undefined).success), so the SDK treats the field as
 * optional and a missing key parses to absent. The real handler then
 * re-parses with the original schema, where absent means undefined —
 * identical behaviour. Nested optionals (inside linkRecord) are
 * unaffected: the adapter only rewrites the top-level shape.
 */
function mcpCompatibleSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (!(schema instanceof z.ZodObject)) return schema;
  const out: Record<string, z.ZodTypeAny> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    const f = field as z.ZodTypeAny;
    if (f instanceof z.ZodOptional) {
      const inner = f.unwrap();
      const desc = (f as z.ZodTypeAny).description as string | undefined;
      const union = z.union([inner, z.undefined()]);
      out[key] = desc ? union.describe(desc) : union;
    } else {
      out[key] = f;
    }
  }
  return z.object(out);
}

const mcpActions: Record<string, VeilAction> = {};
for (const action of veilActions) {
  const adapted: VeilAction = {
    ...action,
    schema: mcpCompatibleSchema(action.schema),
  };
  mcpActions[action.name] = DRY_RUN_ONLY.has(action.name)
    ? wrapDryRunOnly(adapted)
    : adapted;
}

// Throwaway SAK agent — unfunded, never used by VEIL handlers.
const rpcUrl =
  process.env.DEVNET_RPC_URL?.trim() || "https://api.devnet.solana.com";
const throwaway = Keypair.generate();
const agent = new SolanaAgentKit(
  new KeypairWallet(throwaway, rpcUrl),
  rpcUrl,
  {},
);

await startMcpServer(
  // The adapter's Action type is SAK's own; VeilAction is
  // structurally identical (name/similes/description/examples/
  // schema/handler) — the cast is the same one the LangChain path
  // relies on at runtime (createLangchainTools).
  mcpActions as unknown as Parameters<
    typeof startMcpServer
  >[0],
  // The adapter bundles its own nested solana-agent-kit@2.0.9 while
  // the plugin uses 2.0.10 — two class types with separate private
  // `plugins` declarations, so TS rejects the 2.0.10 instance. At
  // runtime the adapter only passes the instance through to
  // action.handler() (which ignores it), so the cast is safe.
  agent as unknown as Parameters<typeof startMcpServer>[1],
  { name: "veil-mcp", version: VERSION },
);
console.error(
  `[veil-mcp] serving ${Object.keys(mcpActions).length} tools over stdio (dryRun only)`,
);
