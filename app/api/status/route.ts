import { NextResponse } from "next/server";
import { AMOUNTS, PAYER_ADDRESS, RING_PROGRAM_ID, getPayerBalanceSol } from "@/lib/rings";

export const dynamic = "force-dynamic";

export async function GET() {
  const balance = await getPayerBalanceSol();
  const funded = balance !== null && balance >= 0.2;
  return NextResponse.json({
    network: "devnet",
    payer: PAYER_ADDRESS,
    ringProgram: RING_PROGRAM_ID,
    balanceSol: balance,
    funded,
    // Demo mode until the payer is funded; then the same buttons run live.
    mode: funded ? "live" : "demo",
    amounts: AMOUNTS,
    explorer: `https://explorer.solana.com/address/${PAYER_ADDRESS}?cluster=devnet`,
  });
}
