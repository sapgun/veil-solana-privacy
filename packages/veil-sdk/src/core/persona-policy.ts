import type { DisclosureEntry } from "./link-attestation.js";

export type PersonaStatus = "active" | "revoked";
export type PersonaType = "human" | "agent";
export type PersonaContext = "DAILY" | "API" | "DEFI";
export type StorageLocation = "device" | "server";

/** Suggested caps from the design spec §7.4 — suggestions, not decisions.
 * 0.005 SOL per payment lets the 0.003 SOL demo transfer pass; 0.01 SOL a day
 * is roughly three demo payments. */
export const SUGGESTED_PER_TX_CAP_LAMPORTS = 5_000_000;
export const SUGGESTED_DAILY_CAP_LAMPORTS = 10_000_000;
/** The demo loop's confidential transfer, in lamports. */
export const DEMO_TRANSFER_LAMPORTS = 3_000_000;
export const LAMPORTS_PER_SOL = 1_000_000_000;

export interface SpendRecord {
  amountLamports: number;
  atMs: number;
  sig?: string;
}

export interface PersonaProfile {
  id: string;
  name: string;
  type: PersonaType;
  context: PersonaContext;
  /** Spy codename for agent personas (e.g. NIGHTINGALE); null for human ones. */
  codename: string | null;
  /** Solana address of the persona's shielded wallet (short form is shown). */
  shieldedSolanaAddress: string;
  /** base64 Ed25519 seed. Null when the key lives elsewhere (DAILY's demo
   * key is server-held) or after the key is discarded at revoke. */
  seedBase64: string | null;
  keyHeldBy: "device" | "server-demo" | "discarded";
  perTxCapLamports: number | null;
  dailyCapLamports: number | null;
  expiryMs: number | null;
  allowedRecipients: string[];
  /** Thin slice: the auditor is the user themselves (self-audit via viewing
   * key). No third-party auditor is attached. */
  auditor: "self" | null;
  /**
   * Link consent records (Stage B) and older plain-string notes. String
   * entries stay as they are — new records are structured LinkRecords.
   * The store version stays 1; no migration runs over old entries.
   */
  disclosures: DisclosureEntry[];
  status: PersonaStatus;
  storage: StorageLocation;
  createdAt: number;
  lastUsedAt: number;
  ledger: SpendRecord[];
  withdrawnLamports: number | null;
  withdrawSig: string | null;
}

export type { DisclosureEntry } from "./link-attestation.js";

export interface PersonaStore {
  version: 1;
  profiles: PersonaProfile[];
  activeId: string | null;
}

export function lamportsToSol(lamports: number): number {
  return lamports / LAMPORTS_PER_SOL;
}

/** "0.005 SOL" — trims trailing zeros the way the balance display does. */
export function formatSol(lamports: number): string {
  const sol = (lamports / LAMPORTS_PER_SOL).toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  return `${sol} SOL`;
}

/** Parse a SOL amount typed by a user ("0.005") into lamports. Null when
 * the input is not a positive number. */
export function parseSolToLamports(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,9})?$/.test(trimmed)) return null;
  const lamports = Math.round(Number(trimmed) * LAMPORTS_PER_SOL);
  return lamports > 0 ? lamports : null;
}

function sameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function todaySpent(profile: PersonaProfile, nowMs: number): number {
  return profile.ledger
    .filter((r) => sameLocalDay(r.atMs, nowMs))
    .reduce((sum, r) => sum + r.amountLamports, 0);
}

export interface SpendCheck {
  ok: boolean;
  /** Plain-language reason when blocked; null when allowed. */
  reason: string | null;
}

/**
 * App-layer policy check (design spec §4, level (a)). The Rings program has
 * no policy input, so this runs in the page before any payment call — a
 * person holding the key can bypass it by calling the API directly. The UI
 * says so (Prototype — app-layer enforced); this is a prototype guard, not
 * on-chain enforcement.
 */
export function canSpend(
  profile: PersonaProfile,
  amountLamports: number,
  nowMs: number,
): SpendCheck {
  if (profile.status !== "active") {
    return { ok: false, reason: "This persona is revoked. It can't pay anymore." };
  }
  if (profile.expiryMs !== null && nowMs > profile.expiryMs) {
    return { ok: false, reason: "This persona expired. Create a new one to keep paying." };
  }
  if (
    profile.perTxCapLamports !== null &&
    amountLamports > profile.perTxCapLamports
  ) {
    return {
      ok: false,
      reason: `Over the per-payment cap of ${formatSol(profile.perTxCapLamports)} for this persona.`,
    };
  }
  if (profile.dailyCapLamports !== null) {
    const spent = todaySpent(profile, nowMs);
    if (spent + amountLamports > profile.dailyCapLamports) {
      return {
        ok: false,
        reason: `Over the daily cap of ${formatSol(profile.dailyCapLamports)} for this persona (${formatSol(spent)} spent today).`,
      };
    }
  }
  return { ok: true, reason: null };
}

/** Append a spend to the ledger (kept to the last 100 records) and stamp
 * lastUsedAt. Returns a new profile; the caller saves the store. */
export function recordSpend(
  profile: PersonaProfile,
  amountLamports: number,
  sig: string | undefined,
  nowMs: number,
): PersonaProfile {
  const ledger = [
    ...profile.ledger,
    { amountLamports, atMs: nowMs, ...(sig ? { sig } : {}) },
  ].slice(-100);
  return { ...profile, ledger, lastUsedAt: nowMs };
}
