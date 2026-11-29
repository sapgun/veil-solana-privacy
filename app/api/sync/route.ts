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
 * POST /api/sync — decrypts the shielded balance (sync_balance.ts).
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
    });
  }
  const balance = await getPayerBalanceSol();
  if (balance === null || balance < 0.05) {
    return NextResponse.json({
      ok: false,
      mode: "demo",
      balanceSol: balance,
      error: "Payer not funded yet — nothing to decrypt on-chain. Demo balance shown in the UI is illustrative only.",
      decrypted: { sol: 0.007, note: "demo: 0.01 deposited - 0.003 transferred = 0.007 private balance (illustrative)" },
    });
  }
  const result = await runExampleScript("sync_balance.ts");
  return NextResponse.json({ ...result, balanceSol: balance });
}
