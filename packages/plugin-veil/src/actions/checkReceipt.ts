// Action 3 — VEIL_CHECK_RECEIPT: verify a VEIL payment receipt.
//
// What a full verification checks (x402 self-facilitate, four checks):
//   1. the transaction exists on-chain and is confirmed,
//   2. the seller decrypted the received amount and it equals the price,
//   3. the payment belongs to this request (signature not used before,
//      payload signature checks out, payment is fresh),
//   4. (optional) a presented link consent record verifies.
//
// Dry run (default true) runs everything checkable offline: signature
// format, claimed amount vs price, the payload signature over the
// canonical payment payload (pure Ed25519), and link-record
// verification (pure Ed25519). It reports the chain checks (1–2) as
// notRun. A live check calls client.x402Server.verifyVeilPayment,
// which reads the chain; that path is NOT verified in this step and
// needs the full presented payment (persona address, payload
// signature, nonce), not just the tx signature.
import { z } from "zod";
import { createVeilServerClient, sellerShieldedAddress } from "@veil/sdk/server";
import {
  base58Decode,
  canonicalPaymentPayload,
  verifyLinkRecord,
  verifyPaymentPayload,
  type LinkRecord,
} from "@veil/sdk";
import { safeParse } from "./parse.js";
import type { VeilAction } from "../types.js";

const linkRecordSchema = z.object({
  version: z.number(),
  personaA: z.string(),
  personaB: z.string(),
  scope: z.enum(["audit", "reputation", "settlement"]),
  expiresAt: z.number(),
  status: z.enum(["active", "revoked"]),
  sigA: z.string(),
  sigB: z.string(),
  id: z.string().optional(),
  personaAName: z.string().optional(),
  personaBName: z.string().optional(),
  verifier: z.string().optional(),
  challenge: z.string().optional(),
  createdAt: z.number().optional(),
  revokedAt: z.number().nullable().optional(),
  custodialNote: z.string().optional(),
});

export const checkReceiptSchema = z.object({
  signature: z
    .string()
    .min(80)
    .max(90)
    .describe("Base58 transaction signature of the payment to verify"),
  priceLamports: z
    .number()
    .int()
    .positive()
    .describe("The expected price in lamports the seller should have received"),
  claimedAmountLamports: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Dry run only: the amount the caller claims arrived, compared against the price offline"),
  personaAddress: z
    .string()
    .optional()
    .describe("Shielded Solana address of the paying persona (needed to verify the payload signature)"),
  payloadSignature: z
    .string()
    .optional()
    .describe("Base58 Ed25519 signature of the canonical payment payload, made by the persona"),
  nonce: z
    .string()
    .optional()
    .describe("One-time nonce the persona signed into the payment payload"),
  resourceUrl: z
    .string()
    .default("/api/x402/resource")
    .describe("Resource path the payment was for (part of the signed payload)"),
  linkRecord: linkRecordSchema
    .optional()
    .describe("Optional link consent record presented with the payment; verified offline (both signatures, not expired, status active)"),
  dryRun: z
    .boolean()
    .default(true)
    .describe("Default true: offline checks only, no chain read. Set false for a full on-chain verification."),
});

export const checkReceiptAction: VeilAction = {
  name: "VEIL_CHECK_RECEIPT",
  similes: [
    "verify a VEIL payment",
    "check a private payment receipt",
    "confirm the seller received the price",
  ],
  description:
    "Verify a VEIL payment receipt: the seller-decrypted amount must equal the price, and an optionally presented link consent record must verify. Dry run (default) checks everything verifiable offline — signature format, price match, payload signature, link record — and reports the on-chain checks as not run. A live check reads the chain and needs the full presented payment.",
  examples: [
    [
      {
        input: {
          signature: "y6WLhMBoUaafmZmYWewTwA4jWVHbDuDB3Fb3AbUc2T5GG7s1o2LmLn7acugzq59a4z82PxSU2LHsE4TdMyVKUaq",
          priceLamports: 1_000_000,
          claimedAmountLamports: 1_000_000,
          dryRun: true,
        },
        output: {
          ok: true,
          dryRun: true,
          signatureFormat: "valid",
          amountMatchesPrice: true,
          payloadSignatureValid: null,
          linkVerified: null,
          chainChecks: "notRun",
        },
        explanation:
          "Offline checks pass: the signature is well-formed and the claimed amount equals the price. The chain checks were not run in dry run.",
      },
    ],
  ],
  schema: checkReceiptSchema,
  handler: async (_agent, input) => {
    const parsedResult = safeParse(checkReceiptSchema, input);
    if (!parsedResult.ok) return parsedResult;
    const parsed = parsedResult.data;
    // Offline check 1: signature shape (base58, 64 bytes -> 87-88 chars).
    let signatureFormat: "valid" | "invalid" = "invalid";
    try {
      if (base58Decode(parsed.signature).length === 64) {
        signatureFormat = "valid";
      }
    } catch {
      signatureFormat = "invalid";
    }
    if (signatureFormat === "invalid") {
      return {
        ok: false,
        dryRun: parsed.dryRun,
        signatureFormat,
        error:
          "The transaction signature is not a valid base58 64-byte signature.",
      };
    }
    // Offline check 2: claimed amount vs price (dry run only).
    const amountMatchesPrice =
      parsed.claimedAmountLamports === undefined
        ? null
        : parsed.claimedAmountLamports === parsed.priceLamports;
    if (amountMatchesPrice === false) {
      return {
        ok: false,
        dryRun: parsed.dryRun,
        signatureFormat,
        amountMatchesPrice,
        error: `Claimed amount ${parsed.claimedAmountLamports} does not equal the price ${parsed.priceLamports}.`,
      };
    }
    // Offline check 3: the payload signature (pure Ed25519). Needs the
    // persona address + payload signature + nonce; skipped (null) when
    // any of them is absent.
    let payloadSignatureValid: boolean | null = null;
    if (parsed.personaAddress && parsed.payloadSignature && parsed.nonce) {
      const seller = await sellerShieldedAddress();
      const canonical = canonicalPaymentPayload({
        resourceUrl: parsed.resourceUrl,
        amountLamports: BigInt(parsed.priceLamports),
        recipientShieldedAddressB64: seller.bytesBase64,
        nonce: parsed.nonce,
      });
      payloadSignatureValid = await verifyPaymentPayload(
        parsed.personaAddress,
        canonical,
        parsed.payloadSignature,
      );
      if (!payloadSignatureValid) {
        return {
          ok: false,
          dryRun: parsed.dryRun,
          signatureFormat,
          amountMatchesPrice,
          payloadSignatureValid,
          error:
            "The payload signature does not check out for this persona and payment.",
        };
      }
    }
    // Offline check 4: link consent record (pure Ed25519, no chain).
    // verifyLinkRecord also takes both personas' statuses; the server
    // cannot see device-side revocation state (same honesty as the
    // x402 verifier), so both are assumed active here — the record's
    // own status, expiry and both signatures are what this check
    // verifies. A revoked record fails the status check first.
    let linkVerified: boolean | null = null;
    if (parsed.linkRecord) {
      const check = await verifyLinkRecord(
        parsed.linkRecord as unknown as LinkRecord,
        "active",
        "active",
        Date.now(),
      );
      linkVerified = check.ok;
      if (!check.ok) {
        return {
          ok: false,
          dryRun: parsed.dryRun,
          signatureFormat,
          amountMatchesPrice,
          payloadSignatureValid,
          linkVerified,
          error: `Link record does not verify: ${check.reason}`,
        };
      }
    }
    if (parsed.dryRun) {
      return {
        ok: true,
        dryRun: true,
        signatureFormat,
        amountMatchesPrice,
        payloadSignatureValid,
        linkVerified,
        chainChecks: "notRun",
        note: "Seller decryption and on-chain confirmation need the chain; run with dryRun false for the full verification.",
      };
    }
    // LIVE PATH — not verified in this step; reads the chain. Needs the
    // full presented payment; a bare tx signature is not enough.
    if (!parsed.personaAddress || !parsed.payloadSignature || !parsed.nonce) {
      return {
        ok: false,
        dryRun: false,
        error:
          "A live receipt check needs personaAddress, payloadSignature and nonce — a transaction signature alone cannot prove the payment belongs to this request.",
      };
    }
    const client = createVeilServerClient();
    const verified = await client.x402Server.verifyVeilPayment({
      presented: {
        signature: parsed.signature,
        slot: null,
        personaAddress: parsed.personaAddress,
        payloadSignature: parsed.payloadSignature,
        nonce: parsed.nonce,
        ...(parsed.linkRecord
          ? { linkRecord: parsed.linkRecord as unknown as LinkRecord }
          : {}),
      },
      resourceUrl: parsed.resourceUrl,
      expectedAmountLamports: BigInt(parsed.priceLamports),
    });
    return {
      ok: true,
      dryRun: false,
      signature: verified.signature,
      slot: verified.slot.toString(),
      decryptedAmountLamports: verified.decryptedAmountLamports.toString(),
      amountMatchesPrice:
        verified.decryptedAmountLamports === BigInt(parsed.priceLamports),
      linkVerified: verified.linkVerified,
    };
  },
};
