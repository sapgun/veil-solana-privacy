// veil-sdk/core — x402 payment payload signing.
// Pure module (no Rings, no storage): the bytes a persona signs to
// authorize one x402 payment, and the verification the server runs.
//
// The payload binds the payment to one resource, one amount, one
// recipient and one nonce. A signature over it proves the holder of the
// persona key agreed to THIS payment — it is not a blanket authorization,
// and replaying it for another resource or amount fails verification.
//
// Both sides share this module so the canonical form cannot drift:
// the browser signs it, the server re-derives it and verifies.
import { signAsync, verifyAsync } from "@noble/ed25519";
import { base58Decode, base58Encode } from "./link-attestation.js";

export const X402_PAYLOAD_VERSION = "VEIL/x402-pay/v1";

/** The exact bytes a persona signs for one x402 payment. Field order is
 * fixed; changing it invalidates every in-flight signature, so don't. */
export function canonicalPaymentPayload(input: {
  resourceUrl: string;
  amountLamports: number | bigint;
  recipientShieldedAddressB64: string;
  nonce: string;
}): string {
  return [
    X402_PAYLOAD_VERSION,
    input.resourceUrl,
    input.amountLamports.toString(),
    input.recipientShieldedAddressB64,
    input.nonce,
  ].join("\n");
}

export async function hashPaymentPayload(canonical: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(canonical);
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", data as BufferSource),
  );
}

/** Sign the payload hash with a 32-byte Ed25519 seed. Returns base64. */
export async function signPaymentPayload(
  seed: Uint8Array,
  canonical: string,
): Promise<string> {
  if (seed.length !== 32) throw new Error("A persona seed is 32 bytes.");
  const hash = await hashPaymentPayload(canonical);
  const sig = await signAsync(hash, seed);
  let s = "";
  for (const b of sig) s += String.fromCharCode(b);
  return btoa(s);
}

/** Sign the payload hash with any VeilSigner (e.g. a connected wallet).
 * The signature verifies against the signer's address, so the caller
 * must present that address as the persona address. Returns base64. */
export async function signPaymentPayloadWithSigner(
  signer: {
    address: string;
    signMessage: (message: Uint8Array) => Promise<Uint8Array>;
  },
  canonical: string,
): Promise<string> {
  const hash = await hashPaymentPayload(canonical);
  const sig = await signer.signMessage(hash);
  if (sig.length !== 64) {
    throw new Error("A payment payload signature is 64 bytes.");
  }
  let s = "";
  for (const b of sig) s += String.fromCharCode(b);
  return btoa(s);
}

/** Verify a payload signature against the persona's address (its Ed25519
 * public key — the stored shieldedSolanaAddress of an API persona). */
export async function verifyPaymentPayload(
  address: string,
  canonical: string,
  signatureB64: string,
): Promise<boolean> {
  try {
    const hash = await hashPaymentPayload(canonical);
    const pubkey = base58Decode(address);
    if (pubkey.length !== 32) return false;
    const raw = atob(signatureB64);
    const sig = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) sig[i] = raw.charCodeAt(i);
    return await verifyAsync(sig, hash, pubkey);
  } catch {
    return false;
  }
}

/** 16 random hex bytes — one nonce per payment attempt. */
export function randomNonce(): string {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export { base58Decode, base58Encode };
