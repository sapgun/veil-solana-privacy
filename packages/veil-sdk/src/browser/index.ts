// veil-sdk/browser — createVeilClient (design §4, thin-slice shape).
// The browser client assembles the namespaces that can run on the
// device: personas, policy, links, x402. Payments execute through the
// x402 adapter, which calls the custodial demo endpoint — the browser
// cannot move shielded funds by itself while the demo funds are
// server-held (design §2.3, thin-slice limit). The server client
// (lib/veil-sdk/server, createVeilServerClient) holds the execution
// namespaces: payments.pay, audit.decryptTransferAmount. One unified
// createVeilClient across both runtimes is a follow-up, once the signer
// abstraction lets a single client work everywhere.
import { canSpend, recordSpend, todaySpent } from "../core/persona-policy.js";
import {
  createLinkRecord,
  revokeLink,
  verifyLinkRecord,
} from "../core/link-attestation.js";
import { createVeilRingPolicy } from "../core/veil-ring-policy.js";
import { createAgentPersona } from "./personas.js";
import * as store from "./personas.js";
import { fetchWithVeilPayment } from "./x402.js";

export interface VeilBrowserClientConfig {
  /** Network the client talks to. Thin slice: devnet only. */
  network?: "devnet";
}

export function createVeilClient(config: VeilBrowserClientConfig = {}) {
  const network = config.network ?? "devnet";
  if (network !== "devnet") {
    throw new Error("Only devnet exists in this build.");
  }
  return {
    network,
    personas: {
      create: createAgentPersona,
      loadStore: store.loadStore,
      saveStore: store.saveStore,
      setActive: store.setActivePersona,
      revoke: store.revokePersona,
      discardKey: store.discardPersonaKey,
      recordWithdrawal: store.recordWithdrawal,
      suggestCodename: store.suggestCodename,
    },
    policy: {
      check: canSpend,
      record: recordSpend,
      todaySpent,
      createRingPolicy: createVeilRingPolicy,
    },
    links: {
      create: createLinkRecord,
      verify: verifyLinkRecord,
      break: revokeLink,
      recordsOf: store.linkRecordsOf,
    },
    x402: {
      fetch: fetchWithVeilPayment,
    },
  };
}

export type VeilBrowserClient = ReturnType<typeof createVeilClient>;
export { fetchWithVeilPayment } from "./x402.js";
export { deviceKeySignerFromSeed, deviceKeySignerFromProfile } from "./signers.js";
export {
  walletAdapterSigner,
  connectWallet,
  disconnectWallet,
  getRegisteredWallets,
  supportsVeilWallet,
  extractFirstSignature,
  STANDARD_CONNECT,
  STANDARD_DISCONNECT,
  SUPPORTED_WALLET_NAMES,
  WALLET_LINK_NOTE,
  type WalletAdapterSigner,
} from "./wallet.js";
export { createAgentPersona } from "./personas.js";
export type { CreateAgentInput } from "./personas.js";
export {
  loadStore,
  saveStore,
  setActivePersona,
  updateProfile,
  revokePersona,
  discardPersonaKey,
  recordWithdrawal,
  addLinkRecord,
  updateLinkRecord,
  linkRecordsOf,
  emptyStore,
  suggestCodename,
  exportPersonaBundle,
  importPersonaBundle,
  STORE_KEY,
  DAILY_ID,
  DEMO_PRIVATE_WALLET,
  CODENAMES,
} from "./personas.js";
