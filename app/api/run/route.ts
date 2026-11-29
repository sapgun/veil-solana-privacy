import { NextResponse } from "next/server";
import {
  LOCAL_RUN_UNAVAILABLE_MESSAGE,
  getPayerBalanceSol,
  localRunAvailable,
  runExampleScript,
} from "@/lib/rings";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/run — runs the full Rings demo loop on devnet:
 * deposit 0.01 SOL -> confidential transfer 0.003 -> withdraw 0.003.
 * Executes the exact Helius example script (deposit_transfer_withdraw.ts).
 * If the payer is not funded yet, returns demo mode and runs nothing.
 * On hosts without the local spike dir / pnpm (e.g. Vercel serverless),
 * fails fast with an honest message instead of hanging on a spawn.
 */
export async function POST() {
  const preflight = localRunAvailable();
  if (!preflight.ok) {
    return NextResponse.json({
      ok: false,
      mode: "live",
      balanceSol: await getPayerBalanceSol(),
      error: LOCAL_RUN_UNAVAILABLE_MESSAGE,
      steps: [
        { name: "deposit", amountSol: 0.01, status: "not run — needs local setup", note: "public: sender + amount visible" },
        { name: "confidential transfer", amountSol: 0.003, status: "not run — needs local setup", note: "public: sender + recipient only — amount hidden" },
        { name: "withdraw", amountSol: 0.003, status: "not run — needs local setup", note: "back to a public address" },
      ],
    });
  }
  const balance = await getPayerBalanceSol();
  if (balance === null || balance < 0.05) {
    return NextResponse.json({
      ok: false,
      mode: "demo",
      balanceSol: balance,
      error:
        "Payer not funded yet (needs >= 0.05 devnet SOL). Demo mode: no on-chain call was made. Fund 4ReyXcbLd23LC9wW9576kxeU5hzJEJQk2aMiQp16dLhv via faucet.solana.com, then run again.",
      steps: [
        { name: "deposit", amountSol: 0.01, status: "demo", note: "public: sender + amount visible" },
        { name: "confidential transfer", amountSol: 0.003, status: "demo", note: "public: sender + recipient only — amount hidden" },
        { name: "withdraw", amountSol: 0.003, status: "demo", note: "back to a public address" },
      ],
    });
  }
  const result = await runExampleScript("deposit_transfer_withdraw.ts");
  return NextResponse.json({ ...result, balanceSol: balance });
}
