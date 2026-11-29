// Server-only helpers. The Helius key and payer key live in server env
// (.env.local) and never reach the browser. All Rings work runs on Solana
// devnet only.
//
// Since the Vercel direct-execution port, the demo loop runs by calling
// @heliuslabs/spr directly (lib/spr-direct.ts) — no pnpm, no spike dir, no
// shell-out — so the same code executes locally and on Vercel serverless.
import {
  DIRECT_UNAVAILABLE_MESSAGE,
  directRunAvailable,
  runDirectLoop,
  syncDirectBalance,
} from "@/lib/spr-direct";

export const PAYER_ADDRESS =
  "4ReyXcbLd23LC9wW9576kxeU5hzJEJQk2aMiQp16dLhv";
export const RING_PROGRAM_ID =
  "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW";
export const EXPLORER = "https://explorer.solana.com";

export const AMOUNTS = {
  depositSol: 0.01,
  transferSol: 0.003,
  withdrawSol: 0.003,
};

export { DIRECT_UNAVAILABLE_MESSAGE, directRunAvailable };

function rpcUrl(): string {
  return (
    process.env.DEVNET_RPC_URL ||
    (process.env.HELIUS_API_KEY
      ? `https://devnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`
      : "")
  );
}

/** Real devnet balance check via Helius RPC. Returns null when unreachable. */
export async function getPayerBalanceSol(): Promise<number | null> {
  const url = rpcUrl();
  if (!url) return null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getBalance",
        params: [PAYER_ADDRESS],
      }),
      signal: AbortSignal.timeout(15000),
    });
    const json = (await res.json()) as {
      result?: { value?: number };
    };
    if (typeof json.result?.value === "number") {
      return json.result.value / 1_000_000_000;
    }
    return null;
  } catch {
    return null;
  }
}

export interface RunResult {
  ok: boolean;
  mode: "live" | "demo";
  output: string;
  signatures: string[];
  error?: string;
}

/** Extract base58-looking signatures (87-88 chars) from script output. */
export function extractSignatures(output: string): string[] {
  const found = output.match(/\b[1-9A-HJ-NP-Za-km-z]{87,88}\b/g) ?? [];
  return [...new Set(found)];
}

/**
 * Run the Rings demo step directly (no subprocess). The `file` argument
 * names the Helius example flow being executed, kept so the API routes are
 * unchanged:
 * - "deposit_transfer_withdraw.ts" -> deposit 0.01 -> confidential transfer
 *   0.003 -> withdraw 0.003 (the full demo loop)
 * - "sync_balance.ts" -> decrypt the shielded balance
 */
export async function runExampleScript(
  file: "deposit_transfer_withdraw.ts" | "sync_balance.ts",
): Promise<RunResult> {
  const preflight = directRunAvailable();
  if (!preflight.ok) {
    return {
      ok: false,
      mode: "live",
      output: "",
      signatures: [],
      error: `${DIRECT_UNAVAILABLE_MESSAGE} (detail: ${preflight.reason})`,
    };
  }
  const log: string[] = [];
  const signatures: string[] = [];
  try {
    if (file === "sync_balance.ts") {
      const result = await syncDirectBalance();
      return {
        ok: true,
        mode: "live",
        output: result.log.join("\n"),
        signatures: [],
      };
    }
    const result = await runDirectLoop(log, signatures);
    return {
      ok: true,
      mode: "live",
      output: result.log.join("\n"),
      signatures: result.signatures,
    };
  } catch (err) {
    const e = err as { message?: string };
    return {
      ok: false,
      mode: "live",
      // Keep partial progress (e.g. a deposit that landed before a later
      // step failed) instead of swallowing it.
      output: log.join("\n"),
      signatures: [...new Set(signatures)],
      error: e.message ?? "direct Rings run failed",
    };
  }
}
