import { NextResponse } from "next/server";
import {
  DIRECT_UNAVAILABLE_MESSAGE,
  directRunAvailable,
} from "@/lib/rings";
import { drainShieldedBalance } from "@/lib/persona-withdraw";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/persona-withdraw — the revoke step that drains the demo
 * shielded wallet's remaining SOL balance to the payer's public address.
 * Body: { personaId?: string } — the caller's profile id, for the record
 * only; profiles live on the device, so the server can't verify it.
 *
 * This moves real devnet funds (shielded -> public payer), so the UI only
 * offers it after a persona is revoked, and the live run stays unverified
 * until the user says so. It never touches the fixed demo loop or its
 * amounts; it withdraws whatever the shielded balance happens to be.
 */
export async function POST(req: Request) {
  const preflight = directRunAvailable();
  if (!preflight.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: DIRECT_UNAVAILABLE_MESSAGE,
        detail: preflight.reason,
      },
      { status: 503 },
    );
  }
  let personaId: string | null = null;
  try {
    const body = (await req.json()) as { personaId?: unknown };
    if (typeof body?.personaId === "string") personaId = body.personaId;
  } catch {
    // Body is optional; draining proceeds without it.
  }
  try {
    const result = await drainShieldedBalance();
    return NextResponse.json({
      ok: true,
      personaId,
      signature: result.signature,
      withdrawnLamports: result.withdrawnLamports.toString(),
      withdrawnSol: Number(result.withdrawnLamports) / 1_000_000_000,
      remainingLamports: result.remainingLamports.toString(),
      remainingSol: Number(result.remainingLamports) / 1_000_000_000,
      log: result.log,
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        personaId,
        error: (e as Error)?.message ?? "withdraw failed",
      },
      { status: 500 },
    );
  }
}
