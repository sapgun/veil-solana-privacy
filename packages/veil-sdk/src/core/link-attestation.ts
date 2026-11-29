// Link consent records — the Stage B "Link by Consent" thin slice.
// Pure module: no imports from the app, no Rings calls. Runs in the browser,
// in Node tests, and in the /api/link-sign route.
//
// What this is: a record that the holders of two persona keys agreed to link
// them, signed by both keys. What it is NOT: a proof. Solana has no
// root->persona derivation primitive, so the Midnight linkSelected proof
// ("both personas come from the same root") cannot be reproduced here. The
// UI and docs call this a "연결 동의 기록" (link consent record), never a
// "연결 증명".
//
// Verification keys — read this before changing anything:
// - An API persona's stored shieldedSolanaAddress IS its Ed25519 public key
//   (createAgentPersona stores ShieldedKeypair.shieldedAddress().
//   solanaAddress(), which is the keypair's public key — verified by
//   experiment 2026-11-29). Signatures made with the persona seed verify
//   against that address.
// - DAILY is different. The DAILY profile's stored shielded address
//   (4N4vA7wK...) is the spike-era registration address: register_private_
//   wallet.ts registered a throwaway SigningKey.generate() keypair and that
//   key was never saved. No one holds it, so nothing can sign for it and
//   nothing will ever verify against it. The demo's shielded funds actually
//   live under the payer-derived shielded wallet, and the server-held DAILY
//   key IS the payer key. So a link record's personaA is the payer's Solana
//   address (DAILY_VERIFICATION_ADDRESS), and /api/link-sign signs with the
//   payer key and returns that address. The record carries a custodial note
//   saying so. Do not "fix" this by putting 4N4vA7wK into personaA —
//   verification would fail for every record.
import { signAsync, verifyAsync } from "@noble/ed25519";
import type { VeilSigner } from "./signer.js";

export type LinkScope = "audit" | "reputation" | "settlement";
export type LinkStatus = "active" | "revoked";

export const LINK_RECORD_VERSION = 1;
/** The demo server's DAILY signing key is the payer keypair. */
export const DAILY_VERIFICATION_ADDRESS =
  "4ReyXcbLd23LC9wW9576kxeU5hzJEJQk2aMiQp16dLhv";
/** Self-audit links live 30 days; verifier-scoped links live 24 hours. */
export const SELF_AUDIT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const VERIFIER_TTL_MS = 24 * 60 * 60 * 1000;

export const CUSTODIAL_NOTE =
  "DAILY signature made by the demo server (key held server-side). " +
  "Verification key is the payer address; the DAILY profile's displayed " +
  "shielded address is the spike-era registration whose throwaway key was not kept.";

export interface LinkRecord {
  version: 1;
  id: string;
  /** Verification key of the DAILY side (payer address in the demo). */
  personaA: string;
  personaAName: string;
  /** Verification key of the API side (its stored shielded address). */
  personaB: string;
  personaBName: string;
  scope: LinkScope;
  /** "self" for self-audit, or a named verifier. */
  verifier: string;
  /** Hex nonce, bound into the signatures so a record can't be replayed
   * for another verifier. */
  challenge: string;
  createdAt: number;
  expiresAt: number;
  /** base64 Ed25519 signatures over the record hash; null until signed. */
  sigA: string | null;
  sigB: string | null;
  status: LinkStatus;
  revokedAt: number | null;
  custodialNote: string | null;
}

export type DisclosureEntry = string | LinkRecord;

export function isLinkRecord(value: unknown): value is LinkRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.version === 1 &&
    typeof v.id === "string" &&
    typeof v.personaA === "string" &&
    typeof v.personaB === "string" &&
    (v.status === "active" || v.status === "revoked")
  );
}

// ---------- base58 (Bitcoin alphabet), no dependency ----------

const B58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Decode(input: string): Uint8Array {
  const bytes: number[] = [0];
  for (const ch of input) {
    const value = B58_ALPHABET.indexOf(ch);
    if (value < 0) throw new Error("Not a base58 address.");
    let carry = value;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i]! * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  for (const ch of input) {
    if (ch !== "1") break;
    leadingZeros++;
  }
  const out = new Uint8Array(leadingZeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[leadingZeros + i] = bytes[bytes.length - 1 - i]!;
  }
  return out;
}

export function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i]!;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j]! * 256;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += B58_ALPHABET[digits[i]!];
  return out;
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

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------- canonical form + hash ----------

/** The exact bytes both sides sign. Field order is fixed; changing it
 * invalidates every existing record, so don't. */
export function canonicalMessage(record: LinkRecord): string {
  return [
    "VEIL/link/v1",
    record.version,
    record.id,
    record.personaA,
    record.personaB,
    record.scope,
    record.verifier,
    record.challenge,
    record.createdAt,
    record.expiresAt,
  ].join("\n");
}

export async function recordHash(record: LinkRecord): Promise<Uint8Array> {
  const data = new TextEncoder().encode(canonicalMessage(record));
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
}

/** Sign the record hash with a 32-byte Ed25519 seed. Returns base64. */
export async function signRecordHash(
  hash: Uint8Array,
  seed: Uint8Array,
): Promise<string> {
  if (seed.length !== 32) throw new Error("A persona seed is 32 bytes.");
  const sig = await signAsync(hash, seed);
  return b64encode(sig);
}

/** Sign the record hash with any VeilSigner (e.g. a connected wallet).
 * The signer holds the key; this only ever sees the signature. The
 * caller must set the record's personaA to the signer's address, or
 * verification will fail. Returns base64. */
export async function signRecordHashWithSigner(
  hash: Uint8Array,
  signer: VeilSigner,
): Promise<string> {
  const sig = await signer.signMessage(hash);
  if (sig.length !== 64) {
    throw new Error("A record signature is 64 bytes.");
  }
  return b64encode(sig);
}

/** Verify one side's signature against its address. */
export async function verifySide(
  record: LinkRecord,
  sig: string | null,
  address: string,
): Promise<boolean> {
  if (!sig) return false;
  try {
    const hash = await recordHash(record);
    const pubkey = base58Decode(address);
    if (pubkey.length !== 32) return false;
    return await verifyAsync(b64decode(sig), hash, pubkey);
  } catch {
    return false;
  }
}

// ---------- record lifecycle ----------

export interface CreateLinkInput {
  personaA: string;
  personaAName: string;
  personaB: string;
  personaBName: string;
  scope: LinkScope;
  verifier: string;
  nowMs: number;
  /** Override the custodial note (e.g. a wallet-signed record carries
   * WALLET_LINK_NOTE instead). Undefined keeps the demo-server note. */
  custodialNote?: string | null;
}

export function createLinkRecord(input: CreateLinkInput): LinkRecord {
  const ttl = input.verifier === "self" ? SELF_AUDIT_TTL_MS : VERIFIER_TTL_MS;
  return {
    version: LINK_RECORD_VERSION,
    id: crypto.randomUUID(),
    personaA: input.personaA,
    personaAName: input.personaAName,
    personaB: input.personaB,
    personaBName: input.personaBName,
    scope: input.scope,
    verifier: input.verifier,
    challenge: randomHex(16),
    createdAt: input.nowMs,
    expiresAt: input.nowMs + ttl,
    sigA: null,
    sigB: null,
    status: "active",
    revokedAt: null,
    custodialNote:
      input.custodialNote === undefined
        ? CUSTODIAL_NOTE
        : input.custodialNote,
  };
}

export function revokeLink(record: LinkRecord, nowMs: number): LinkRecord {
  return { ...record, status: "revoked", revokedAt: nowMs };
}

export interface LinkCheck {
  ok: boolean;
  reason: string | null;
}

/**
 * Full verification: both signatures, not expired, not revoked, and both
 * personas still active. The caller passes the personas' current statuses —
 * that is how a persona revoke invalidates its links (self-audit: the
 * device store is the source of truth).
 */
export async function verifyLinkRecord(
  record: LinkRecord,
  personaAStatus: "active" | "revoked",
  personaBStatus: "active" | "revoked",
  nowMs: number,
): Promise<LinkCheck> {
  if (record.status === "revoked") {
    return { ok: false, reason: "This link was broken. It no longer verifies." };
  }
  if (nowMs > record.expiresAt) {
    return { ok: false, reason: "This link expired. Make a new one." };
  }
  if (personaAStatus !== "active" || personaBStatus !== "active") {
    return {
      ok: false,
      reason: "A persona in this link is revoked, so the link is void.",
    };
  }
  if (!(await verifySide(record, record.sigA, record.personaA))) {
    return { ok: false, reason: "The DAILY signature doesn't check out." };
  }
  if (!(await verifySide(record, record.sigB, record.personaB))) {
    return { ok: false, reason: "The API persona signature doesn't check out." };
  }
  return { ok: true, reason: null };
}

export function linkExpiryText(record: LinkRecord, nowMs: number): string {
  if (record.status === "revoked") return "Broken";
  if (nowMs > record.expiresAt) return "Expired";
  const days = Math.max(
    1,
    Math.round((record.expiresAt - nowMs) / (24 * 60 * 60 * 1000)),
  );
  return `Good for ${days} more day${days === 1 ? "" : "s"}`;
}
