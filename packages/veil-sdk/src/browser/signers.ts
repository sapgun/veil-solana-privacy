// veil-sdk/browser — DeviceKeySigner (design §3.2).
// The persona seed held on the device, behind the VeilSigner interface.
// The seed never leaves this object: callers get signatures, not bytes.
// Used for the x402 payment payload signature and link record signatures.
// This is NOT the fund holder in the thin slice — the demo's shielded
// funds live under the server payer (custodial demo); the device key
// proves WHO authorized the payment, the server moves the funds.
import { getPublicKey, sign } from "@noble/ed25519";
import { base58Encode } from "../core/link-attestation.js";
import type { VeilSigner } from "../core/signer.js";
import type { PersonaProfile } from "../core/persona-policy.js";

function b64decode(input: string): Uint8Array {
  const s = atob(input);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Wrap a 32-byte Ed25519 seed as a VeilSigner. */
export function deviceKeySignerFromSeed(seed: Uint8Array): VeilSigner {
  if (seed.length !== 32) {
    throw new Error("A device key seed is 32 bytes.");
  }
  const address = base58Encode(getPublicKey(seed));
  return {
    address,
    async signTransaction(message: Uint8Array): Promise<Uint8Array> {
      return sign(message, seed);
    },
    async signMessage(message: Uint8Array): Promise<Uint8Array> {
      return sign(message, seed);
    },
  };
}

/** The signer for a device-held persona profile. Null when the profile
 * holds no device key (DAILY's demo key is server-held; a revoked persona
 * has its key discarded). */
export function deviceKeySignerFromProfile(
  profile: PersonaProfile,
): VeilSigner | null {
  if (!profile.seedBase64) return null;
  try {
    return deviceKeySignerFromSeed(b64decode(profile.seedBase64));
  } catch {
    return null;
  }
}
