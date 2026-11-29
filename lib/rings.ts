// Server-only helpers. The Helius key lives in server env (.env.local) and
// never reaches the browser. All Rings work runs on Solana devnet only.
import { execFile } from "node:child_process";
import { accessSync, constants as fsConstants, existsSync } from "node:fs";
import { join } from "node:path";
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

/**
 * Human message shown when the hosted site cannot execute a new Rings run.
 * The live site still shows the real devnet balance and the past real
 * transactions — it just cannot start a new loop from serverless.
 */
export const LOCAL_RUN_UNAVAILABLE_MESSAGE =
  "This hosted site shows the real devnet balance and the past real Rings transactions, but it cannot execute a new Rings run: the Helius example scripts and pnpm are not available in this serverless runtime. To run the deposit → confidential transfer → withdraw loop yourself, clone the repo and follow the local-run instructions in the README.";

function findPnpm(): string | null {
  // Same PATH augmentation the script spawn uses, so a local checkout where
  // pnpm lives in ~/.local/bin is still detected.
  const dirs = [
    `${process.env.HOME ?? ""}/.local/bin`,
    ...(process.env.PATH ?? "").split(":"),
  ].filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, "pnpm");
    try {
      accessSync(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // not here
    }
  }
  return null;
}

/**
 * Fast preflight (filesystem checks only, no subprocess, no network): can
 * this server actually run the Rings example scripts? True on a local
 * checkout, false on Vercel serverless where the spike dir and pnpm do not
 * exist. Callers must check this before spawning anything, so a hosted
 * request fails in milliseconds instead of hanging until a spawn timeout.
 */
export function localRunAvailable(): { ok: boolean; reason?: string } {
  if (!existsSync(TS_CLIENT_DIR)) {
    return { ok: false, reason: `spike dir not found: ${TS_CLIENT_DIR}` };
  }
  if (!findPnpm()) {
    return { ok: false, reason: "pnpm not found on this server" };
  }
  return { ok: true };
}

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
  // Fail fast on hosts that cannot run the scripts (e.g. Vercel serverless):
  // never spawn pnpm into a ~4-minute timeout when the spike dir is absent.
  const preflight = localRunAvailable();
  if (!preflight.ok) {
    return {
      ok: false,
      mode: "live",
      output: "",
      signatures: [],
      error: `${LOCAL_RUN_UNAVAILABLE_MESSAGE} (detail: ${preflight.reason})`,
    };
  }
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
