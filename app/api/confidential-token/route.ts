import { NextResponse } from "next/server";
import {
  CT_DECIMALS,
  CT_DEPOSIT_TOKENS,
  CT_MINT,
  CT_TRANSFER_TOKENS,
  CT_WITHDRAW_TOKENS,
  getConfidentialState,
  runConfidentialDemo,
} from "@/lib/confidential-token";

// Proof generation + several sequential transactions; give it a minute.
export const maxDuration = 60;
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = await getConfidentialState();
    return NextResponse.json({ ok: true, ...state });
  } catch (error) {
    console.error("[confidential-token] state error", error);
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "confidential state failed",
      },
      { status: 500 },
    );
  }
}

export async function POST() {
  try {
    const receipt = await runConfidentialDemo();
    return NextResponse.json({
      ok: true,
      ...receipt,
      amounts: {
        depositTokens: CT_DEPOSIT_TOKENS.toString(),
        transferTokens: CT_TRANSFER_TOKENS.toString(),
        withdrawTokens: CT_WITHDRAW_TOKENS.toString(),
        decimals: CT_DECIMALS,
      },
      mint: CT_MINT,
    });
  } catch (error) {
    console.error("[confidential-token] run error", error);
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "confidential demo failed",
      },
      { status: 500 },
    );
  }
}
