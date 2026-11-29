// Action 2 — VEIL_PRIVATE_PAY: one confidential transfer from a
// persona, to the demo seller, on Solana devnet.
//
// Order of operations — the policy check runs BEFORE any chain call,
// and dryRun never touches the chain at all:
//   1. Look the persona up in the registry (unknown id -> error).
//   2. client.policy.check(profile, amount, now): revoked / expired /
//      over per-payment cap / over daily cap -> { ok: false, blocked:
//      true, reason } — nothing touched the chain.
//   3. dryRun (default true) -> { ok: true, dryRun: true, ... } —
//      what WOULD be paid, to whom, under which caps. No chain call.
//   4. Live (dryRun: false) -> client.payments.pay(...) to the demo
//      seller's shielded address, then recordSpend on the profile.
//      LIVE EXECUTION IS NOT VERIFIED IN THIS STEP and must only run
//      with a separate user approval per payment.
//
// NOTE on the SDK shape: the task brief described
// payments.pay({ amountLamports, dryRun }) — that signature does not
// exist. The SDK's payments.pay takes a TransferInput and sends it;
// the policy check and the dryRun short-circuit live in THIS handler,
// composing client.policy.check + client.payments.pay. The behaviour
// is the same; the composition point is the plugin, not the SDK.
import { z } from "zod";
import {
  createVeilServerClient,
  sellerShieldedAddress,
} from "@veil/sdk/server";
import { CAP_ENFORCEMENT_LABEL, formatSol, recordSpend } from "@veil/sdk";
import { getPersona, updatePersona } from "../registry.js";
import { safeParse } from "./parse.js";
import type { VeilAction } from "../types.js";

export const privatePaySchema = z.object({
  personaId: z.string().uuid().describe("The persona id from VEIL_CREATE_PERSONA"),
  amountLamports: z
    .number()
    .int()
    .positive()
    .describe("Amount in lamports (1 SOL = 1,000,000,000 lamports)"),
  dryRun: z
    .boolean()
    .default(true)
    .describe("Default true: validate policy and report what would be paid without touching the chain. Set false only for a live payment with user approval."),
});

export const privatePayAction: VeilAction = {
  name: "VEIL_PRIVATE_PAY",
  similes: [
    "pay privately with VEIL",
    "send a shielded payment",
    "make a confidential transfer",
  ],
  description:
    "Pay privately from a VEIL persona to the demo seller on Solana devnet (0.001 SOL demo price). The persona's spending caps are checked before anything touches the chain; an over-cap payment is blocked with a reason. Dry run is the default and moves no funds. A live payment needs dryRun false and a separate user approval.",
  examples: [
    [
      {
        input: {
          personaId: "95085b2c-042b-4069-b8fc-20e1454543de",
          amountLamports: 1_000_000,
          dryRun: true,
        },
        output: {
          ok: true,
          dryRun: true,
          personaId: "95085b2c-042b-4069-b8fc-20e1454543de",
          amountLamports: 1_000_000,
          amountSol: "0.001 SOL",
          recipient: "demo seller (shielded)",
          policyCheck: "passed",
          enforcement: "Prototype — app-layer enforced",
        },
        explanation:
          "Policy check passed; a dry run reports the payment without sending it.",
      },
    ],
    [
      {
        input: {
          personaId: "95085b2c-042b-4069-b8fc-20e1454543de",
          amountLamports: 10_000_000,
          dryRun: true,
        },
        output: {
          ok: false,
          blocked: true,
          reason: "Over the per-payment cap of 0.005 SOL for this persona.",
        },
        explanation:
          "0.01 SOL is above the 0.005 SOL per-payment cap, so the payment is blocked before any chain call.",
      },
    ],
  ],
  schema: privatePaySchema,
  handler: async (_agent, input) => {
    const parsedResult = safeParse(privatePaySchema, input);
    if (!parsedResult.ok) return parsedResult;
    const parsed = parsedResult.data;
    const profile = getPersona(parsed.personaId);
    if (!profile) {
      return {
        ok: false,
        error: `Unknown persona id: ${parsed.personaId}. Create one with VEIL_CREATE_PERSONA first.`,
      };
    }
    const client = createVeilServerClient();
    const nowMs = Date.now();
    const check = client.policy.check(profile, parsed.amountLamports, nowMs);
    if (!check.ok) {
      return { ok: false, blocked: true, reason: check.reason };
    }
    const seller = await sellerShieldedAddress();
    if (parsed.dryRun) {
      return {
        ok: true,
        dryRun: true,
        personaId: profile.id,
        codename: profile.codename,
        amountLamports: parsed.amountLamports,
        amountSol: formatSol(parsed.amountLamports),
        recipient: "demo seller (shielded)",
        recipientSolanaAddress: seller.solanaAddress,
        policyCheck: "passed",
        enforcement: CAP_ENFORCEMENT_LABEL,
      };
    }
    // LIVE PATH — not verified in this step; only with separate user
    // approval per payment. The demo endpoint only pays the demo seller.
    const result = await client.payments.pay({
      recipientShieldedAddressB64: seller.bytesBase64,
      amountLamports: BigInt(parsed.amountLamports),
    });
    updatePersona(
      recordSpend(profile, parsed.amountLamports, result.signature ?? undefined, nowMs),
    );
    return {
      ok: true,
      dryRun: false,
      personaId: profile.id,
      signature: result.signature,
      slot: result.slot !== null ? Number(result.slot) : null,
      amountLamports: Number(result.amountLamports),
      amountSol: formatSol(parsed.amountLamports),
      enforcement: CAP_ENFORCEMENT_LABEL,
    };
  },
};
