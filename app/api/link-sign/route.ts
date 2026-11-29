import { NextResponse } from "next/server";
import { getPublicKeyAsync } from "@noble/ed25519";
import {
  base58Encode,
  CUSTODIAL_NOTE,
  DAILY_VERIFICATION_ADDRESS,
  isLinkRecord,
  recordHash,
  signRecordHash,
  verifySide,
  type LinkRecord,
} from "@/lib/link-attestation";
import { loadPayerKey } from "@/lib/persona-withdraw";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/link-sign — the DAILY side of a link consent record.
 * Body: { record: LinkRecord } — the record with the API persona's
 * signature already on it (sigB) and DAILY's signature empty (sigA null).
 *
 * The server signs with the payer key (the demo's server-held DAILY key)
 * and returns sigA. It does NOT store the record: the completed record
 * lives on the user's device, in both personas' disclosures. The server
 * verifies sigB first, so it never signs a record the API side didn't
 * agree to, and refuses any record whose personaA isn't the payer address
 * (the only key it holds).
 *
 * No chain call, no funds moved. Same pattern as /api/persona-withdraw.
 */
export async function POST(req: Request) {
  let record: unknown;
  try {
    const body = (await req.json()) as { record?: unknown };
    record = body?.record;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Send the link record as JSON: { record }." },
      { status: 400 },
    );
  }
  if (!isLinkRecord(record)) {
    return NextResponse.json(
      { ok: false, error: "That is not a link consent record." },
      { status: 400 },
    );
  }
  const link = record as LinkRecord;
  if (link.sigA !== null) {
    return NextResponse.json(
      { ok: false, error: "DAILY already signed this record." },
      { status: 400 },
    );
  }
  if (!link.sigB) {
    return NextResponse.json(
      {
        ok: false,
        error: "The API persona hasn't signed this record yet — sign it on the device first.",
      },
      { status: 400 },
    );
  }
  if (link.personaA !== DAILY_VERIFICATION_ADDRESS) {
    return NextResponse.json(
      {
        ok: false,
        error: "This record names a DAILY key the server doesn't hold.",
      },
      { status: 400 },
    );
  }
  // The API side must check out before the server lends its signature.
  if (!(await verifySide(link, link.sigB, link.personaB))) {
    return NextResponse.json(
      { ok: false, error: "The API persona signature doesn't check out." },
      { status: 400 },
    );
  }
  try {
    const signing = await loadPayerKey();
    const seed = signing.secretBytes();
    if (seed.length !== 32) {
      throw new Error("The demo server key is not a 32-byte seed.");
    }
    const signerAddress = base58Encode(await getPublicKeyAsync(seed));
    if (signerAddress !== DAILY_VERIFICATION_ADDRESS) {
      throw new Error("The demo server key doesn't match the DAILY verification address.");
    }
    const hash = await recordHash(link);
    const sigA = await signRecordHash(hash, seed);
    return NextResponse.json({
      ok: true,
      sigA,
      signerAddress,
      custodialNote: CUSTODIAL_NOTE,
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error:
          (e as Error)?.message ??
          "The demo server couldn't sign — is the payer key configured?",
      },
      { status: 503 },
    );
  }
}
