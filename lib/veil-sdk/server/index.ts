// veil-sdk/server — createVeilServerClient (design §4, thin-slice shape).
// The server client holds the execution namespaces: payments (variable
// transfer + balance) and audit (seller-side decryption). Policy checks
// run here too — the same canSpend the browser runs, so a server caller
// can pre-check before executing.
//
// Deposit/withdraw are NOT in the thin slice minimum (design §5.1):
// deposit maps to the demo loop's deposit step in spr-direct.ts and the
// variable withdraw already exists as drainShieldedBalance in
// lib/persona-withdraw.ts. Wiring them into payments.* is the follow-up
// once the server modules physically move into lib/veil-sdk/server.
import { VeilError } from "../core/errors";
import { canSpend, recordSpend, todaySpent } from "../../persona-policy";
import { createVeilRingPolicy } from "../../veil-ring-policy";
import {
  decryptTransferAmount,
  shieldedBalanceLamports,
  transferShielded,
  type TransferInput,
  type TransferResult,
} from "./payments";
import { serverPayerSigner } from "./signers";
import { verifyVeilPayment, buildPaymentRequired } from "./x402-server";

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
export { serverPayerSigner } from "./signers";
export {
  transferShielded,
  shieldedBalanceLamports,
  decryptTransferAmount,
  getSellerKeypair,
  sellerShieldedAddress,
  getSprClient,
} from "./payments";
export {
  buildPaymentRequired,
  parsePaymentSignature,
  verifyVeilPayment,
  x402ResourceGet,
  DEMO_RESOURCE_PRICE_LAMPORTS,
  PREMIUM_RESOURCE_PRICE_LAMPORTS,
} from "./x402-server";
