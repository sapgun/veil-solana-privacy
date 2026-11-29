// Persona key generation — imported on demand only (dynamic import from
// the page), because the shielded-keypair code pulls a multi-MB SDK chunk
// (WASM hasher) that the demo page should not pay for up front.
//
// Only the keypair subpath of @heliuslabs/spr is imported: the full index
// pulls the client, prover and wallet code too. The WASM behind
// initializePoseidon is emitted as a static asset by the webpack alias in
// next.config.ts; without it the client build cannot resolve the .wasm
// files (the repo's established pattern keeps spr server-only, and this
// module is the one deliberate exception).
import {
  ShieldedKeypair,
  SigningKey,
  initializePoseidon,
} from "@heliuslabs/spr/keypair";
import type { PersonaProfile, StorageLocation } from "./persona-policy.js";

function b64encode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export interface CreateAgentInput {
  name: string;
  perTxCapLamports: number;
  dailyCapLamports: number;
  storage: StorageLocation;
}

/**
 * Mint one API agent persona on this device: a fresh Ed25519 seed, a
 * ShieldedKeypair derived from it, and the shielded address shown in the
 * profile. The seed never leaves the device except through an encrypted
 * export bundle the user creates (see exportPersonaBundle in
 * lib/persona-store.ts). Throws when the Poseidon WASM behind the shielded
 * address can't load — the UI shows that plainly instead of faking an
 * address.
 */
export async function createAgentPersona(
  input: CreateAgentInput,
): Promise<PersonaProfile> {
  const name = input.name.trim();
  if (!name) throw new Error("Give the agent a codename first.");
  if (!Number.isFinite(input.perTxCapLamports) || input.perTxCapLamports <= 0) {
    throw new Error("An agent persona needs a per-payment cap above zero.");
  }
  if (!Number.isFinite(input.dailyCapLamports) || input.dailyCapLamports < input.perTxCapLamports) {
    throw new Error("The daily cap can't be below the per-payment cap.");
  }
  await initializePoseidon();
  const signing = SigningKey.generate();
  const seed = signing.secretBytes();
  const keypair = ShieldedKeypair.fromKeypair(signing);
  const address = keypair.shieldedAddress().solanaAddress();
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name,
    type: "agent",
    context: "API",
    codename: name.toUpperCase(),
    shieldedSolanaAddress: address,
    seedBase64: b64encode(seed),
    keyHeldBy: "device",
    perTxCapLamports: input.perTxCapLamports,
    dailyCapLamports: input.dailyCapLamports,
    expiryMs: null,
    allowedRecipients: [],
    auditor: "self",
    disclosures: [],
    status: "active",
    storage: input.storage,
    createdAt: now,
    lastUsedAt: now,
    ledger: [],
    withdrawnLamports: null,
    withdrawSig: null,
  };
}
