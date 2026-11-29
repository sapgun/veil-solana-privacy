// @veil/plugin-veil — in-memory persona registry (server-held demo only).
//
// The demo has no persona database: the browser keeps profiles in
// localStorage, and this plugin keeps them in a module-level Map for
// the life of the host process. A restart loses them — that is the
// same honesty as the rest of the demo (custodial demo, devnet only).
// Profiles carry the seed (server-held key, same model as the demo's
// ServerPayerSigner); the registry never returns a seed to a caller,
// and handlers strip it from every result.
import type { PersonaProfile } from "@veil/sdk";

const registry = new Map<string, PersonaProfile>();

export function registerPersona(profile: PersonaProfile): void {
  registry.set(profile.id, profile);
}

export function getPersona(id: string): PersonaProfile | undefined {
  return registry.get(id);
}

export function updatePersona(profile: PersonaProfile): void {
  registry.set(profile.id, profile);
}

export function listPersonas(): PersonaProfile[] {
  return [...registry.values()];
}

/** Public summary of a profile: everything except the seed. */
export function personaSummary(profile: PersonaProfile): Record<string, unknown> {
  return {
    personaId: profile.id,
    codename: profile.codename,
    context: profile.context,
    shieldedSolanaAddress: profile.shieldedSolanaAddress,
    perTxCapLamports: profile.perTxCapLamports,
    dailyCapLamports: profile.dailyCapLamports,
    status: profile.status,
    storage: profile.storage,
    createdAt: profile.createdAt,
  };
}
