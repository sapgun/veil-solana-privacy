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
import { canSpend, recordSpend, todaySpent } from "../../persona-policy";
import {
  createLinkRecord,
  revokeLink,
  verifyLinkRecord,
} from "../../link-attestation";
import { createVeilRingPolicy } from "../../veil-ring-policy";
import { createAgentPersona } from "./personas";
import * as store from "./personas";
import { fetchWithVeilPayment } from "./x402";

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
export { fetchWithVeilPayment } from "./x402";
export { deviceKeySignerFromSeed, deviceKeySignerFromProfile } from "./signers";
export { createAgentPersona } from "./personas";
