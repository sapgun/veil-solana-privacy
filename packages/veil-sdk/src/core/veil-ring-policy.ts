// VeilRingPolicy — the policy parameters for a VEIL ring.
//
// These are the values that will become Custom Ring policy inputs once the
// Helius Custom Rings audit closes (expected December 2026). NOTHING in this
// file is proof-enforced yet: `enforcement` is "app-layer-prototype" until a
// Custom Ring policy proof carries these values, and `policyProof` stays
// null until then. The app-layer `canSpend` check in lib/persona-policy.ts
// is the only enforcement today, and the UI says so.
//
// Design docs: ~/workspace/dev3pack-veil-solana-spike/VEIL_STAGE_C_PLAN.md
// §5.3 (schema draft), VEIL_STAGE_C_AUDITOR_KEYS.md §3.3 (auditorKeyRef).
// Do not treat this schema as the Helius spec — the spec is unpublished
// until the audit closes, and this file gets adjusted to match it.

/** Which ring the policy belongs to. Only "default" exists today. */
export type RingKind = "default" | "custom";

/**
 * How the caps are enforced.
 * - "app-layer-prototype": checked by `canSpend` on the page. A person
 *   holding the key can bypass it by calling the API directly.
 * - "ring-policy-proof": carried inside a Custom Ring policy proof. This
 *   value must not be used until a Custom Ring actually enforces it.
 */
export type PolicyEnforcement = "app-layer-prototype" | "ring-policy-proof";

/** Caps apply per persona. A ring-wide scope is not designed yet. */
export type PolicyScope = "per-persona";

/**
 * The one label the UI uses wherever a cap is shown. Single-sourced so the
 * wording stays identical on /app and on the landing page. Korean docs call
 * the same label "프로토타입 — 앱 계층 강제".
 */
export const CAP_ENFORCEMENT_LABEL = "Prototype — app-layer enforced";

export interface VeilRingPolicy {
  version: 1;
  ringKind: RingKind;
  enforcement: PolicyEnforcement;
  /** Per-payment cap in lamports. Null means no per-payment cap. */
  perTxCapLamports: number | null;
  /** Daily cap in lamports. Null means no daily cap. */
  dailyCapLamports: number | null;
  /**
   * The window the daily cap counts over, in hours. 24 means "today" in
   * local time, matching `todaySpent` in lib/persona-policy.ts. Helius may
   * define the window differently — adjust when the spec lands.
   */
  dailyWindowHours: number;
  scope: PolicyScope;
  /**
   * The `keyId` of the auditor key reference (see AuditorKeyRef in
   * VEIL_STAGE_C_AUDITOR_KEYS.md §3.2). Null means no auditor key is
   * attached. This is a reference, never key material.
   */
  auditorKeyRef: string | null;
  /**
   * The policy proof that carries these values on-chain. Null until Custom
   * Rings exist. When a ring enforces the policy, this holds the proof
   * reference instead of null.
   */
  policyProof: null;
}

export interface CreateVeilRingPolicyInput {
  ringKind?: RingKind;
  perTxCapLamports?: number | null;
  dailyCapLamports?: number | null;
  dailyWindowHours?: number;
  auditorKeyRef?: string | null;
}

/**
 * Build a policy. Defaults to the Default Ring with app-layer prototype
 * enforcement — the only honest combination today. Throws on the same
 * rules the persona creation form enforces: caps must be positive, and the
 * daily cap can't be below the per-payment cap.
 */
export function createVeilRingPolicy(
  input: CreateVeilRingPolicyInput = {},
): VeilRingPolicy {
  const perTxCapLamports = input.perTxCapLamports ?? null;
  const dailyCapLamports = input.dailyCapLamports ?? null;
  const dailyWindowHours = input.dailyWindowHours ?? 24;
  if (perTxCapLamports !== null) {
    if (!Number.isFinite(perTxCapLamports) || perTxCapLamports <= 0) {
      throw new Error("A per-payment cap must be above zero.");
    }
  }
  if (dailyCapLamports !== null) {
    if (!Number.isFinite(dailyCapLamports) || dailyCapLamports <= 0) {
      throw new Error("A daily cap must be above zero.");
    }
    if (perTxCapLamports !== null && dailyCapLamports < perTxCapLamports) {
      throw new Error("The daily cap can't be below the per-payment cap.");
    }
  }
  if (!Number.isFinite(dailyWindowHours) || dailyWindowHours <= 0) {
    throw new Error("The daily window must be above zero hours.");
  }
  const ringKind = input.ringKind ?? "default";
  if (ringKind === "custom") {
    throw new Error("Custom Rings are still in audit — a custom-ring policy can't be created yet.");
  }
  return {
    version: 1,
    ringKind,
    // Deliberately fixed, not a parameter: nothing is proof-enforced yet.
    enforcement: "app-layer-prototype",
    perTxCapLamports,
    dailyCapLamports,
    dailyWindowHours,
    scope: "per-persona",
    auditorKeyRef: input.auditorKeyRef ?? null,
    policyProof: null,
  };
}

/** Structural check for a policy read back from storage or a bundle. */
export function isVeilRingPolicy(value: unknown): value is VeilRingPolicy {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.version === 1 &&
    (v.ringKind === "default" || v.ringKind === "custom") &&
    // Only app-layer enforcement is valid while policyProof is null.
    // "ring-policy-proof" becomes valid only when policyProof stops being
    // null — that change lands with the Custom Rings migration.
    v.enforcement === "app-layer-prototype" &&
    (v.perTxCapLamports === null ||
      (typeof v.perTxCapLamports === "number" &&
        Number.isFinite(v.perTxCapLamports) &&
        v.perTxCapLamports > 0)) &&
    (v.dailyCapLamports === null ||
      (typeof v.dailyCapLamports === "number" &&
        Number.isFinite(v.dailyCapLamports) &&
        v.dailyCapLamports > 0)) &&
    typeof v.dailyWindowHours === "number" &&
    Number.isFinite(v.dailyWindowHours) &&
    v.dailyWindowHours > 0 &&
    v.scope === "per-persona" &&
    (v.auditorKeyRef === null || typeof v.auditorKeyRef === "string") &&
    v.policyProof === null
  );
}
