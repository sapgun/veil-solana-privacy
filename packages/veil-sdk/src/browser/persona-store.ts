// Persona profiles: device storage, migration bundles, codenames.
// Client-side only. No Rings imports here — this module stays small and
// loads with the page. Key generation lives in lib/persona-keys.ts and is
// imported on demand, because the shielded-keypair code pulls a multi-MB
// SDK chunk (WASM hasher) that the demo page should not pay for up front.
import {
  SUGGESTED_DAILY_CAP_LAMPORTS,
  SUGGESTED_PER_TX_CAP_LAMPORTS,
  type DisclosureEntry,
  type PersonaProfile,
  type PersonaStore,
  type StorageLocation,
} from "../core/persona-policy.js";
import { isLinkRecord, type LinkRecord } from "../core/link-attestation.js";

export const STORE_KEY = "veil.personas.v1";
export const DAILY_ID = "daily";
export const DEMO_PRIVATE_WALLET =
  "4N4vA7wKvCKzJPJuNbDmG3bHsQv6wrmdnDDT3QfzMyZx";

/** Spy codenames for agent personas — one word, caps, Veil's register.
 * The user picked the spy concept for agents; the dice button offers one. */
export const CODENAMES = [
  "NIGHTINGALE",
  "FALCON",
  "ORCHID",
  "SABLE",
  "WREN",
  "CIPHER",
  "LANTERN",
  "MARLOWE",
  "IVY",
  "VELVET",
  "HARROW",
  "JUNO",
];

export function suggestCodename(used: string[]): string {
  const free = CODENAMES.filter((c) => !used.includes(c));
  const pool = free.length > 0 ? free : CODENAMES;
  return pool[Math.floor(Math.random() * pool.length)]!;
}

function dailyProfile(): PersonaProfile {
  const now = Date.now();
  return {
    id: DAILY_ID,
    name: "Daily",
    type: "human",
    context: "DAILY",
    codename: null,
    shieldedSolanaAddress: DEMO_PRIVATE_WALLET,
    seedBase64: null,
    // Honest note: the demo's shielded key lives on the server (payer
    // keypair). That is the demo's temporary structure, not the model —
    // a persona's key belongs on its owner's device.
    keyHeldBy: "server-demo",
    perTxCapLamports: null,
    dailyCapLamports: null,
    expiryMs: null,
    allowedRecipients: [],
    auditor: "self",
    disclosures: [],
    status: "active",
    storage: "device",
    createdAt: now,
    lastUsedAt: now,
    ledger: [],
    withdrawnLamports: null,
    withdrawSig: null,
  };
}

export function emptyStore(): PersonaStore {
  return { version: 1, profiles: [dailyProfile()], activeId: DAILY_ID };
}

function isProfile(value: unknown): value is PersonaProfile {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    (v.type === "human" || v.type === "agent") &&
    typeof v.shieldedSolanaAddress === "string" &&
    Array.isArray(v.ledger)
  );
}

export function loadStore(): PersonaStore {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as PersonaStore;
    if (
      parsed.version !== 1 ||
      !Array.isArray(parsed.profiles) ||
      !parsed.profiles.every(isProfile)
    ) {
      return emptyStore();
    }
    // The built-in DAILY profile is always present; it is the fallback
    // persona for the demo flow.
    if (!parsed.profiles.some((p) => p.id === DAILY_ID)) {
      parsed.profiles = [dailyProfile(), ...parsed.profiles];
    }
    if (parsed.activeId === null || !parsed.profiles.some((p) => p.id === parsed.activeId)) {
      parsed.activeId = DAILY_ID;
    }
    return parsed;
  } catch {
    return emptyStore();
  }
}

export function saveStore(store: PersonaStore): boolean {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

function b64encode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function b64decode(input: string): Uint8Array {
  const s = atob(input);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function setActivePersona(store: PersonaStore, id: string): PersonaStore {
  if (!store.profiles.some((p) => p.id === id)) return store;
  return { ...store, activeId: id };
}

export function updateProfile(
  store: PersonaStore,
  id: string,
  update: (p: PersonaProfile) => PersonaProfile,
): PersonaStore {
  return {
    ...store,
    profiles: store.profiles.map((p) => (p.id === id ? update(p) : p)),
  };
}

/** Revoke: block future payments. The key stays until the balance is
 * withdrawn — a revoked key that still holds funds is not a finished
 * revoke (design spec §3.1). */
export function revokePersona(store: PersonaStore, id: string): PersonaStore {
  return updateProfile(store, id, (p) => ({ ...p, status: "revoked" }));
}

/** Discard the device key after a successful drain. The profile stays as a
 * revoked record, without key material. */
export function discardPersonaKey(store: PersonaStore, id: string): PersonaStore {
  return updateProfile(store, id, (p) => ({
    ...p,
    seedBase64: null,
    keyHeldBy: "discarded",
  }));
}

/** Mark a drain as done on the profile: amount withdrawn + receipt. */
export function recordWithdrawal(
  store: PersonaStore,
  id: string,
  withdrawnLamports: number,
  sig: string | null,
): PersonaStore {
  return updateProfile(store, id, (p) => ({
    ...p,
    withdrawnLamports,
    withdrawSig: sig,
  }));
}

// ---------- Link consent records (Stage B) ----------
// A record lives in the disclosures of BOTH personas it links, so either
// side shows the connection. Old plain-string disclosures are left alone.

/** The structured link records in a profile's disclosures. */
export function linkRecordsOf(profile: PersonaProfile): LinkRecord[] {
  return profile.disclosures.filter(isLinkRecord);
}

export function addLinkRecord(
  store: PersonaStore,
  id: string,
  record: LinkRecord,
): PersonaStore {
  return updateProfile(store, id, (p) => ({
    ...p,
    disclosures: [...p.disclosures, record],
  }));
}

export function updateLinkRecord(
  store: PersonaStore,
  id: string,
  recordId: string,
  update: (r: LinkRecord) => LinkRecord,
): PersonaStore {
  return updateProfile(store, id, (p) => ({
    ...p,
    disclosures: p.disclosures.map((d) =>
      isLinkRecord(d) && d.id === recordId ? update(d) : d,
    ),
  }));
}

export type { DisclosureEntry };

// ---------- Migration: encrypted export / import ----------
// There is no server store in this app yet, so "server" storage is shown
// as unavailable in the UI and migration runs as an encrypted bundle:
// device -> file -> another device. The bundle format is the same shape a
// future server upload would carry, so nothing here has to be re-done
// when the server store lands.

interface PersonaBundle {
  v: 1;
  salt: string;
  iv: string;
  data: string;
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 100_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Encrypt a profile into a portable bundle. The file holds the persona
 * key — keep it private. */
export async function exportPersonaBundle(
  profile: PersonaProfile,
  passphrase: string,
): Promise<string> {
  if (passphrase.length < 8) {
    throw new Error("Use a passphrase of at least 8 characters for the export file.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(profile));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    plaintext as BufferSource,
  );
  const bundle: PersonaBundle = {
    v: 1,
    salt: b64encode(salt),
    iv: b64encode(iv),
    data: b64encode(new Uint8Array(ciphertext)),
  };
  return JSON.stringify(bundle);
}

/** Decrypt a bundle back into a profile. The imported copy gets a fresh id
 * and lands on this device; its status is kept as stored. */
export async function importPersonaBundle(
  bundleJson: string,
  passphrase: string,
): Promise<PersonaProfile> {
  const bundle = JSON.parse(bundleJson) as PersonaBundle;
  if (bundle.v !== 1 || typeof bundle.data !== "string") {
    throw new Error("This file is not a VEIL persona export.");
  }
  const key = await deriveKey(passphrase, b64decode(bundle.salt));
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64decode(bundle.iv) as BufferSource },
      key,
      b64decode(bundle.data) as BufferSource,
    );
  } catch {
    throw new Error("Wrong passphrase, or the file is damaged.");
  }
  const profile = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  if (!isProfile(profile)) {
    throw new Error("The file decrypted, but it holds no valid persona.");
  }
  return {
    ...profile,
    id: crypto.randomUUID(),
    storage: "device",
    lastUsedAt: Date.now(),
  };
}

export { SUGGESTED_DAILY_CAP_LAMPORTS, SUGGESTED_PER_TX_CAP_LAMPORTS };
export type { StorageLocation };
