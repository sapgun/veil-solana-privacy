import { NextResponse } from "next/server";
import { AMOUNTS, PAYER_ADDRESS, RING_PROGRAM_ID, directRunAvailable, getPayerBalanceSol } from "@/lib/rings";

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
    // Whether this server can actually execute a new Rings run. True
    // wherever the Helius RPC and payer key are configured — local dev and
    // Vercel alike — since the loop now runs by calling @heliuslabs/spr
    // directly instead of shelling out to example scripts.
    canExecute: directRunAvailable().ok,
    amounts: AMOUNTS,
    explorer: `https://explorer.solana.com/address/${PAYER_ADDRESS}?cluster=devnet`,
  });
}
