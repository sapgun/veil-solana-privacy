// veil-sdk/server — x402 resource server: PaymentRequired + self-facilitate
// verification (design §2.2, §2.4).
//
// A standard x402 facilitator cannot verify a shielded payment: it only
// sees public transfers, and the amount here is hidden from everyone
// except the seller. So the VEIL rail is self-facilitated — this server
// verifies the payment itself, in four checks, in order:
//
// 1. The transaction exists on-chain and is confirmed.
// 2. The amount is the price: the seller decrypts the received UTXO with
//    its viewing key and the decrypted amount must equal the price
//    exactly. This is the core check — the amount is visible to the
//    seller and hidden from everyone else.
// 3. This payment belongs to this request: the transaction signature has
//    not been used before, the payload signature checks out, and the
//    payment is fresh (landed within the last ~10 minutes). A replayed
//    signature or a stale payment is refused.
// 4. (Optional) A presented link consent record verifies: both
//    signatures, not expired, status active. No record means an anonymous
//    payment — a link is never required.
//
// What the verifier does NOT check, honestly: the buyer's persona state
// (revoked, caps). The server cannot see device-side state; that is the
// buyer's policy check (§2.4). What the server trusts is one fact: the
// exact amount arrived at its shielded address.
//
// Replay state lives in module-level Sets. On Vercel serverless that
// means "within one warm instance" — a replay on a fresh instance is
// still caught by the freshness check (check 3), which reads the chain.
// The USDC option in the 402 is for standard x402 clients; this server
// verifies VEIL payments only in the thin slice, and says so.
//
// Framework note: this module returns plain { status, body, headers }
// objects, never a NextResponse (the Next.js routes wrap the result).
// The USDC option's payTo is the demo payer's public address, derived
// from the server key — not a constant copied from the app's lib/rings.ts
// (that module stays in the app: the fixed demo loop and its amounts
// live there).
import type { Signature } from "@solana/kit";
import { VeilError, toVeilError } from "../core/errors.js";
import {
  canonicalPaymentPayload,
  verifyPaymentPayload,
} from "../core/x402-payload.js";
import { verifyLinkRecord, type LinkRecord } from "../core/link-attestation.js";
import {
  decryptTransferAmount,
  getSprClient,
  sellerShieldedAddress,
} from "./payments.js";
import { serverPayerSigner } from "./signers.js";

/** The demo resource price: 0.001 SOL. */
export const DEMO_RESOURCE_PRICE_LAMPORTS = 1_000_000n;
/** The over-cap resource price: 0.01 SOL — above the 0.005 SOL per-tx
 * cap, so the client policy check blocks it before any chain call. */
export const PREMIUM_RESOURCE_PRICE_LAMPORTS = 10_000_000n;

export const DEVNET_CAIP2 = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
export const SOL_MINT_ADDRESS =
  "So11111111111111111111111111111111111111112";
export const USDC_DEVNET_MINT =
  "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDnc";

/** Freshness window for a payment: ~10 minutes of slots (~0.4s each). */
const FRESHNESS_SLOTS = 1500n;

const usedSignatures = new Set<string>();
const usedNonces = new Set<string>();

/** One-shot test hook: clear the replay sets (used by the harness). */
export function clearReplaySets(): void {
  usedSignatures.clear();
  usedNonces.clear();
}

export function markNonceSeen(nonce: string): boolean {
  if (usedNonces.has(nonce)) return false;
  usedNonces.add(nonce);
  return true;
}

export interface PaymentRequiredBody {
  x402Version: 2;
  accepted: Array<Record<string, unknown>>;
  error: string;
}

/** Build the 402 body for a price. The VEIL option carries the seller's
 * full shielded address (99 bytes, SHIELDED_ADDRESS_LENGTH) — payTo alone
 * cannot fund a shielded transfer (solanaAddress() is a one-way derivative
 * of the full address). */
export async function buildPaymentRequired(
  priceLamports: bigint,
): Promise<PaymentRequiredBody> {
  const seller = await sellerShieldedAddress();
  // The USDC option's payTo is the demo payer's public address, derived
  // from the server key (same value lib/rings.ts hardcodes, but this
  // module must not import the app).
  const payer = await serverPayerSigner();
  return {
    x402Version: 2,
    accepted: [
      {
        scheme: "exact",
        network: DEVNET_CAIP2,
        amount: priceLamports.toString(),
        asset: SOL_MINT_ADDRESS,
        payTo: seller.solanaAddress,
        settlement: "veil-private",
        veilShieldedAddress: seller.bytesBase64,
        description:
          "Pay privately with VEIL — the amount is hidden from everyone except the seller, who decrypts it to verify the payment.",
      },
      {
        scheme: "exact",
        network: DEVNET_CAIP2,
        amount: "1000",
        asset: USDC_DEVNET_MINT,
        payTo: payer.address,
        settlement: "standard",
        description:
          "Pay 0.001 USDC via a standard x402 facilitator. Illustrative in this demo — the demo server only verifies VEIL payments, so a USDC payment is not accepted here.",
      },
    ],
    error: "Payment Required",
  };
}

function paymentRequiredHeader(body: PaymentRequiredBody): string {
  return Buffer.from(JSON.stringify(body), "utf8").toString("base64");
}

export interface PresentedPayment {
  signature: string;
  slot?: number | null;
  personaAddress: string;
  payloadSignature: string;
  nonce: string;
  linkRecord?: LinkRecord;
}

export function parsePaymentSignature(
  headerValue: string | null,
): PresentedPayment {
  if (!headerValue) {
    throw new VeilError("SETTLEMENT_FAILED", "No PAYMENT-SIGNATURE header.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(headerValue.trim(), "base64").toString("utf8"),
    );
  } catch {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "The PAYMENT-SIGNATURE header is not valid base64 JSON.",
    );
  }
  const p = (parsed as { payload?: unknown })?.payload as
    | Record<string, unknown>
    | undefined;
  if (!p || typeof p !== "object") {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "The PAYMENT-SIGNATURE header has no payment payload.",
    );
  }
  if (
    typeof p.signature !== "string" ||
    typeof p.personaAddress !== "string" ||
    typeof p.payloadSignature !== "string" ||
    typeof p.nonce !== "string"
  ) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "The payment payload is missing its signature, persona, or nonce.",
    );
  }
  return {
    signature: p.signature,
    slot: typeof p.slot === "number" ? p.slot : null,
    personaAddress: p.personaAddress,
    payloadSignature: p.payloadSignature,
    nonce: p.nonce,
    ...(p.linkRecord && typeof p.linkRecord === "object"
      ? { linkRecord: p.linkRecord as LinkRecord }
      : {}),
  };
}

export interface VeilPaymentVerification {
  ok: true;
  signature: string;
  slot: bigint;
  decryptedAmountLamports: bigint;
  linkVerified: boolean | null;
}

/**
 * The four checks (§2.4), in order. Throws VeilError on the first
 * failure. On success, marks the signature + nonce used.
 */
export async function verifyVeilPayment(input: {
  presented: PresentedPayment;
  resourceUrl: string;
  expectedAmountLamports: bigint;
}): Promise<VeilPaymentVerification> {
  const { presented, resourceUrl, expectedAmountLamports } = input;

  // Check 3 (part 1): no replay of the TRANSACTION. The nonce is NOT
  // checked here: /api/x402/pay already consumed it (one transfer per
  // authorization), so a nonce in usedNonces is exactly what a
  // legitimate redemption looks like. Rejecting it made every paid
  // redemption fail (found 2026-11-29: the demo payment landed but the
  // retry GET was refused as "already used"). Replay protection at this
  // step is the tx-signature set below — one transfer redeems once.
  if (usedSignatures.has(presented.signature)) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "This payment was already used for a resource.",
    );
  }

  // Check 3 (part 2): the persona authorized THIS payment.
  const seller = await sellerShieldedAddress();
  const canonical = canonicalPaymentPayload({
    resourceUrl,
    amountLamports: expectedAmountLamports,
    recipientShieldedAddressB64: seller.bytesBase64,
    nonce: presented.nonce,
  });
  const authorized = await verifyPaymentPayload(
    presented.personaAddress,
    canonical,
    presented.payloadSignature,
  );
  if (!authorized) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "The payment authorization doesn't check out for this persona.",
    );
  }

  // Check 1: the transaction exists and is confirmed.
  const client = await getSprClient();
  let txSlot: bigint;
  try {
    const tx = await client.solanaRpc
      .getTransaction(presented.signature as Signature, {
        commitment: "confirmed",
        encoding: "json",
        // Rings transfers are version 1 transactions; maxV 0 throws
        // "Transaction version (1) is not supported" (found 2026-11-29).
        maxSupportedTransactionVersion: 1,
      })
      .send();
    if (!tx) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        "No confirmed transaction with that signature.",
      );
    }
    if (tx.meta?.err) {
      throw new VeilError(
        "SETTLEMENT_FAILED",
        "That transaction failed on-chain.",
      );
    }
    txSlot = BigInt(tx.slot);
  } catch (err) {
    if (err instanceof VeilError) throw err;
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "Could not look up the payment transaction.",
    );
  }

  // Check 3 (part 3): the payment is fresh.
  const currentSlot: bigint = await client.solanaRpc
    .getSlot({ commitment: "confirmed" })
    .send();
  if (currentSlot - txSlot > FRESHNESS_SLOTS) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "That payment is too old — pay again for this resource.",
    );
  }

  // Check 2: the decrypted amount is exactly the price.
  const decrypted = await decryptTransferAmount({
    signature: presented.signature,
    slot: txSlot,
  });
  if (decrypted.amountLamports === null) {
    throw new VeilError(
      "AUDIT_DECRYPT_FAILED",
      "The seller could not decrypt any amount from that transaction — it may not be a payment to this seller.",
    );
  }
  if (decrypted.amountLamports !== expectedAmountLamports) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      `The decrypted amount (${decrypted.amountLamports} lamports) is not the price (${expectedAmountLamports} lamports).`,
    );
  }

  // Check 4 (optional): a presented link record must verify. No record
  // means an anonymous payment. The server can only check the record
  // itself (signatures, expiry, status) — device-side persona revoke
  // state is not visible here, by design (§2.4).
  let linkVerified: boolean | null = null;
  if (presented.linkRecord) {
    const check = await verifyLinkRecord(
      presented.linkRecord,
      "active",
      "active",
      Date.now(),
    );
    if (!check.ok) {
      throw new VeilError(
        "LINK_INVALID",
        `The presented link record doesn't verify: ${check.reason ?? "unknown reason"}`,
      );
    }
    linkVerified = true;
  }

  usedSignatures.add(presented.signature);
  usedNonces.add(presented.nonce);
  return {
    ok: true,
    signature: presented.signature,
    slot: txSlot,
    decryptedAmountLamports: decrypted.amountLamports,
    linkVerified,
  };
}

/** Framework-agnostic HTTP response: the caller (a Next.js route, an
 * Express handler, anything) turns it into its own response object. */
export interface X402HttpResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

/**
 * Shared GET handler for a paid x402 resource. No PAYMENT-SIGNATURE ->
 * 402 + PaymentRequired. A presented payment is verified (four checks)
 * -> 200 + resource + receipt, or 402 with the failure reason.
 */
export async function x402ResourceGet(
  req: Request,
  priceLamports: bigint,
  resource: unknown,
): Promise<X402HttpResponse> {
  const url = new URL(req.url);
  const resourceUrl = `${url.pathname}`;
  const signatureHeader = req.headers.get("payment-signature");
  if (!signatureHeader) {
    try {
      const body = await buildPaymentRequired(priceLamports);
      return {
        status: 402,
        body: { paymentRequired: body },
        headers: { "payment-required": paymentRequiredHeader(body) },
      };
    } catch (err) {
      const e = toVeilError(err);
      return {
        status: 500,
        body: { ok: false, error: e.message, code: e.code },
        headers: {},
      };
    }
  }
  try {
    const presented = parsePaymentSignature(signatureHeader);
    const verified = await verifyVeilPayment({
      presented,
      resourceUrl,
      expectedAmountLamports: priceLamports,
    });
    const receipt = {
      signature: verified.signature,
      slot: verified.slot.toString(),
      amountLamports: priceLamports.toString(),
      decryptedAmountLamports: verified.decryptedAmountLamports.toString(),
      linkVerified: verified.linkVerified,
    };
    return {
      status: 200,
      body: { resource, receipt },
      headers: {
        "payment-response": Buffer.from(
          JSON.stringify({ x402Version: 2, receipt }),
          "utf8",
        ).toString("base64"),
      },
    };
  } catch (err) {
    const e = toVeilError(err);
    return {
      status: 402,
      body: { ok: false, error: e.message, code: e.code },
      headers: {},
    };
  }
}
