// veil-sdk/browser — personas.
// The key-generation module is imported on demand only (dynamic import),
// because the shielded-keypair code pulls a multi-MB WASM chunk the page
// should not pay for up front. The store itself is small and loads with
// the page. Both are re-exported here so new code imports from the SDK
// namespace; the implementation lives in ../core/persona-keys.ts and
// the store in ./persona-store.ts.
import type { CreateAgentInput } from "../core/persona-keys.js";
import type { PersonaProfile } from "../core/persona-policy.js";

export async function createAgentPersona(
  input: CreateAgentInput,
): Promise<PersonaProfile> {
  const m = await import("../core/persona-keys.js");
  return m.createAgentPersona(input);
}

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
} from "./persona-store.js";
export type { CreateAgentInput };
