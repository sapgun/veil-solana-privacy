// Server-only helpers. The Helius key lives in server env (.env.local) and
// never reaches the browser. All Rings work runs on Solana devnet only.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const PAYER_ADDRESS =
  "4ReyXcbLd23LC9wW9576kxeU5hzJEJQk2aMiQp16dLhv";
export const RING_PROGRAM_ID =
  "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW";
export const EXPLORER = "https://explorer.solana.com";
export const SPIKE_DIR =
  process.env.SPIKE_DIR ??
  "/home/hatch/workspace/dev3pack-veil-solana-spike";
export const TS_CLIENT_DIR = `${SPIKE_DIR}/privacy-ring-examples/typescript-client`;

export const AMOUNTS = {
  depositSol: 0.01,
  transferSol: 0.003,
  withdrawSol: 0.003,
};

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
 * Run one of the Helius Rings example scripts (the exact code from the
 * privacy-ring-examples repo) with the server-side env. Only called when the
 * payer is funded; otherwise the caller returns demo mode without running.
 */
export async function runExampleScript(
  file: "deposit_transfer_withdraw.ts" | "sync_balance.ts" | "register_private_wallet.ts",
): Promise<RunResult> {
  const apiKey = process.env.HELIUS_API_KEY;
  const payerKeypair =
    process.env.DEVNET_PAYER_KEYPAIR ?? `${SPIKE_DIR}/payer.json`;
  if (!apiKey) {
    return {
      ok: false,
      mode: "demo",
      output: "",
      signatures: [],
      error: "HELIUS_API_KEY is not set on the server.",
    };
  }
  try {
    const { stdout, stderr } = await execFileAsync(
      "pnpm",
      ["example", `examples/${file}`],
      {
        cwd: TS_CLIENT_DIR,
        timeout: 240_000,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          API_KEY: apiKey,
          ZOLANA_PAYER_KEYPAIR: payerKeypair,
          PATH: `${process.env.HOME}/.local/bin:${process.env.PATH ?? ""}`,
        },
      },
    );
    const output = `${stdout}\n${stderr}`.trim();
    return {
      ok: true,
      mode: "live",
      output,
      signatures: extractSignatures(output),
    };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const output = `${e.stdout ?? ""}\n${e.stderr ?? ""}`.trim();
    return {
      ok: false,
      mode: "live",
      output,
      signatures: extractSignatures(output),
      error: e.message ?? "example script failed",
    };
  }
}
