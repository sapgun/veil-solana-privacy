// veil-sdk/browser — personas.
// The key-generation module is imported on demand only (dynamic import),
// because the shielded-keypair code pulls a multi-MB WASM chunk the page
// should not pay for up front. The store itself is small and loads with
// the page. Both are re-exported here so new code imports from the SDK
// namespace; the files themselves stay where they are (thin slice: no
// physical move, no import changes in /app).
import type { CreateAgentInput } from "../../persona-keys";
import type { PersonaProfile } from "../../persona-policy";

export async function createAgentPersona(
  input: CreateAgentInput,
): Promise<PersonaProfile> {
  const m = await import("../../persona-keys");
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
} from "../../persona-store";
export type { CreateAgentInput };
