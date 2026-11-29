// veil-sdk/server — createVeilServerClient (design §4, thin-slice shape).
// The server client holds the execution namespaces: payments (variable
// transfer + balance) and audit (seller-side decryption). Policy checks
// run here too — the same canSpend the browser runs, so a server caller
// can pre-check before executing.
//
// Deposit/withdraw are NOT in the thin slice minimum (design §5.1):
// deposit maps to the demo loop's deposit step in spr-direct.ts and the
// variable withdraw already exists as drainShieldedBalance in
// ./persona-withdraw.ts (exported from this entry). Wiring them into
// payments.* is the follow-up.
import { VeilError } from "../core/errors.js";
import { canSpend, recordSpend, todaySpent } from "../core/persona-policy.js";
import { createVeilRingPolicy } from "../core/veil-ring-policy.js";
import { createAgentPersona } from "../core/persona-keys.js";
import {
  decryptTransferAmount,
  shieldedBalanceLamports,
  transferShielded,
  type TransferInput,
  type TransferResult,
} from "./payments.js";
import { serverPayerSigner } from "./signers.js";
import { verifyVeilPayment, buildPaymentRequired } from "./x402-server.js";

export interface VeilServerClientConfig {
  network?: "devnet";
}

export function createVeilServerClient(
  config: VeilServerClientConfig = {},
) {
  const network = config.network ?? "devnet";
  if (network !== "devnet") {
    throw new Error("Only devnet exists in this build.");
  }
  return {
    network,
    personas: {
      /**
       * Mint one API agent persona on this server: a fresh Ed25519 seed,
       * a ShieldedKeypair derived from it, and the shielded address in
       * the profile. The seed lives in the returned profile (server-held
       * for the demo) — callers must not log it or send it to a client.
       * The browser client has the same create() for device-held keys.
       */
      create: createAgentPersona,
    },
    payments: {
      /**
       * One confidential transfer from the demo payer's shielded wallet.
       * Variable amount — the thin-slice pay(). Set dryRun to build the
       * whole transfer without sending.
       */
      pay: async (input: TransferInput): Promise<TransferResult> => {
        if (input.amountLamports <= 0n) {
          throw new VeilError(
            "SETTLEMENT_FAILED",
            "A transfer amount must be above zero.",
          );
        }
        return transferShielded(input);
      },
      balance: shieldedBalanceLamports,
    },
    audit: {
      /** Decrypt what the seller received in one transaction. */
      decryptTransferAmount,
    },
    policy: {
      check: canSpend,
      record: recordSpend,
      todaySpent,
      createRingPolicy: createVeilRingPolicy,
    },
    x402Server: {
      buildPaymentRequired,
      verifyVeilPayment,
    },
    signer: serverPayerSigner,
  };
}

export type VeilServerClient = ReturnType<typeof createVeilServerClient>;
export { serverPayerSigner } from "./signers.js";
export { createAgentPersona } from "../core/persona-keys.js";
export type { CreateAgentInput } from "../core/persona-keys.js";
export {
  loadPayerKey,
  drainShieldedBalance,
} from "./persona-withdraw.js";
export {
  transferShielded,
  shieldedBalanceLamports,
  decryptTransferAmount,
  getSellerKeypair,
  sellerShieldedAddress,
  getSprClient,
} from "./payments.js";
export {
  buildPaymentRequired,
  parsePaymentSignature,
  verifyVeilPayment,
  x402ResourceGet,
  markNonceSeen,
  clearReplaySets,
  DEMO_RESOURCE_PRICE_LAMPORTS,
  PREMIUM_RESOURCE_PRICE_LAMPORTS,
} from "./x402-server.js";
export type { X402HttpResponse } from "./x402-server.js";
