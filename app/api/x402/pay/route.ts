import { NextResponse } from "next/server";
import { directRunAvailable } from "@/lib/rings";
import { toVeilError, VeilError } from "@/lib/veil-sdk/core/errors";
import {
  canonicalPaymentPayload,
  verifyPaymentPayload,
} from "@/lib/veil-sdk/core/x402-payload";
import {
  DEMO_RESOURCE_PRICE_LAMPORTS,
  markNonceSeen,
} from "@/lib/veil-sdk/server/x402-server";
import {
  sellerShieldedAddress,
  transferShielded,
} from "@/lib/veil-sdk/server/payments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/x402/pay — custodial-demo execution for the x402 thin slice.
 * Body: { amountLamports, recipientShieldedAddress (base64 96-byte),
 * personaId, personaAddress, payloadSignature, nonce, resourceUrl }.
 *
 * This endpoint exists because the demo's shielded funds are server-held:
 * the browser cannot move them. It only ever pays the exact demo price
 * (0.001 SOL) to the demo seller, and only with a valid persona
 * signature over the payment payload. Anything else is refused before
 * any chain call. The device key proves WHO authorized the payment;
 * the server moves the funds. That is the custodial demo, labelled as
 * such in the UI — not the model. A wallet-held persona will sign and
 * fund its own transfer once WalletAdapterSigner lands.
 */
export async function POST(req: Request) {
  const preflight = directRunAvailable();
  if (!preflight.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "The demo server has no payer key configured (set DEVNET_PAYER_KEYPAIR_JSON).",
        detail: preflight.reason,
      },
      { status: 503 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Send the payment as JSON." },
      { status: 400 },
    );
  }

  try {
    const amountLamports = body.amountLamports;
    if (
      typeof amountLamports !== "number" ||
      !Number.isInteger(amountLamports) ||
      BigInt(amountLamports) !== DEMO_RESOURCE_PRICE_LAMPORTS
    ) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        `This demo endpoint only pays the demo price (${DEMO_RESOURCE_PRICE_LAMPORTS} lamports).`,
      );
    }
    const recipient = body.recipientShieldedAddress;
    if (typeof recipient !== "string" || !recipient) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        "A recipient shielded address is required.",
      );
    }
    const seller = await sellerShieldedAddress();
    if (recipient !== seller.bytesBase64) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        "This demo endpoint only pays the demo seller.",
      );
    }
    const personaAddress = body.personaAddress;
    const payloadSignature = body.payloadSignature;
    const nonce = body.nonce;
    const resourceUrl = body.resourceUrl;
    if (
      typeof personaAddress !== "string" ||
      typeof payloadSignature !== "string" ||
      typeof nonce !== "string" ||
      typeof resourceUrl !== "string"
    ) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        "The payment is missing its persona, signature, nonce, or resource.",
      );
    }
    const canonical = canonicalPaymentPayload({
      resourceUrl,
      amountLamports,
      recipientShieldedAddressB64: recipient,
      nonce,
    });
    const authorized = await verifyPaymentPayload(
      personaAddress,
      canonical,
      payloadSignature,
    );
    if (!authorized) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        "The payment authorization doesn't check out for this persona.",
      );
    }
    if (!markNonceSeen(nonce)) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        "This payment authorization was already used.",
      );
    }

    const result = await transferShielded({
      recipientShieldedAddressB64: recipient,
      amountLamports: DEMO_RESOURCE_PRICE_LAMPORTS,
    });
    return NextResponse.json({
      ok: true,
      personaId: typeof body.personaId === "string" ? body.personaId : null,
      signature: result.signature,
      slot: result.slot !== null ? Number(result.slot) : null,
      amountLamports: Number(result.amountLamports),
      custodialDemo: true,
    });
  } catch (err) {
    const e = toVeilError(err);
    return NextResponse.json(e.toJSON(), { status: 500 });
  }
}
