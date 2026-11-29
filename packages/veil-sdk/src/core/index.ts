// veil-sdk/core — isomorphic re-exports.
// The thin slice does NOT move the existing modules: /app and the API
// routes keep importing them from lib/ directly, so nothing already
// working changes. The SDK core re-exports them behind the veil-sdk
// namespace instead, and new code is written against this surface.
// The physical move (files relocating into lib/veil-sdk/) is a later,
// mechanical step once an external consumer exists.
export * from "./errors.js";
export * from "./signer.js";
export * from "./x402-payload.js";

export {
  canSpend,
  recordSpend,
  todaySpent,
  formatSol,
  parseSolToLamports,
  lamportsToSol,
  SUGGESTED_PER_TX_CAP_LAMPORTS,
  SUGGESTED_DAILY_CAP_LAMPORTS,
  DEMO_TRANSFER_LAMPORTS,
  LAMPORTS_PER_SOL,
  type PersonaProfile,
  type PersonaStore,
  type PersonaStatus,
  type PersonaType,
  type PersonaContext,
  type StorageLocation,
  type SpendCheck,
  type SpendRecord,
} from "./persona-policy.js";

export {
  createVeilRingPolicy,
  isVeilRingPolicy,
  CAP_ENFORCEMENT_LABEL,
  type VeilRingPolicy,
  type PolicyEnforcement,
  type RingKind,
  type PolicyScope,
  type CreateVeilRingPolicyInput,
} from "./veil-ring-policy.js";

export {
  createLinkRecord,
  verifyLinkRecord,
  revokeLink,
  verifySide,
  signRecordHash,
  signRecordHashWithSigner,
  recordHash,
  canonicalMessage,
  linkExpiryText,
  isLinkRecord,
  base58Encode,
  base58Decode,
  LINK_RECORD_VERSION,
  DAILY_VERIFICATION_ADDRESS,
  CUSTODIAL_NOTE,
  SELF_AUDIT_TTL_MS,
  VERIFIER_TTL_MS,
  type LinkRecord,
  type LinkCheck,
  type LinkScope,
  type LinkStatus,
  type DisclosureEntry,
  type CreateLinkInput,
} from "./link-attestation.js";
