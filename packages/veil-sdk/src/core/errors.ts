// veil-sdk/core — error shape (design §4.6).
// One error shape across the SDK: a machine-readable code plus a
// human-readable message. `detail` may carry a plain-language reason;
// it never carries key material or seeds.
export type VeilErrorCode =
  | "POLICY_CAP_EXCEEDED" // cap exceeded (per-tx or daily)
  | "PERSONA_REVOKED" // revoked persona
  | "PERSONA_EXPIRED" // expired persona
  | "LINK_INVALID" // link record verification failed
  | "WALLET_NOT_CONNECTED" // a wallet signer is needed but none is connected
  | "CUSTODIAL_DEMO_ONLY" // a call that only works on the custodial demo path
  | "RING_UNAVAILABLE" // a Custom Ring was called but does not exist yet ("still in audit")
  | "SETTLEMENT_FAILED" // chain call failed (RPC / proof / confirmation)
  | "AUDIT_DECRYPT_FAILED"; // decryption failed (no key / key mismatch)

export class VeilError extends Error {
  readonly code: VeilErrorCode;
  readonly detail?: string;

  constructor(code: VeilErrorCode, message: string, detail?: string) {
    super(message);
    this.name = "VeilError";
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }

  toJSON(): { ok: false; error: string; code: VeilErrorCode; detail?: string } {
    return {
      ok: false,
      error: this.message,
      code: this.code,
      ...(this.detail !== undefined ? { detail: this.detail } : {}),
    };
  }
}

/** Normalize an unknown throw into a VeilError (chain failures land here). */
export function toVeilError(err: unknown): VeilError {
  if (err instanceof VeilError) return err;
  const message = (err as { message?: unknown })?.message;
  return new VeilError(
    "SETTLEMENT_FAILED",
    typeof message === "string" && message ? message : "settlement failed",
  );
}
