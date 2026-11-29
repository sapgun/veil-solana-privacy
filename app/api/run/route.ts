import { NextResponse } from "next/server";
import {
  DIRECT_UNAVAILABLE_MESSAGE,
  directRunAvailable,
  getPayerBalanceSol,
  runExampleScript,
} from "@/lib/rings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/run — runs the full Rings demo loop on devnet:
 * deposit 0.01 SOL -> confidential transfer 0.003 -> withdraw 0.003.
 * Executes the loop by calling @heliuslabs/spr directly (no subprocess),
 * so it works locally and on Vercel serverless alike.
 * If the payer is not funded yet, returns demo mode and runs nothing.
 */
export async function POST() {
  const preflight = directRunAvailable();
  if (!preflight.ok) {
    return NextResponse.json({
      ok: false,
      mode: "live",
      balanceSol: await getPayerBalanceSol(),
      error: DIRECT_UNAVAILABLE_MESSAGE,
      steps: [
        { name: "deposit", amountSol: 0.01, status: "not run — server not configured", note: "public: sender + amount visible" },
        { name: "confidential transfer", amountSol: 0.003, status: "not run — server not configured", note: "public: sender + recipient only — amount hidden" },
        { name: "withdraw", amountSol: 0.003, status: "not run — server not configured", note: "back to a public address" },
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
