// veil-sdk/server — ServerPayerSigner (design §3.2).
// The demo-mode signer: the server-held devnet payer key. This is the
// CUSTODIAL DEMO path — the server holds the key, so every payment
// through it must be labelled "custodial demo" in the UI and docs. It
// exists so the demo runs without a wallet; it is not the model. The
// kitSigner bridge exposes the @solana/kit TransactionSigner the Rings
// execution needs for fee-paying; the VeilSigner interface itself stays
// kit-free.
import { getPublicKeyAsync, signAsync } from "@noble/ed25519";
import {
  ShieldedKeypair,
  initializePoseidon,
  type TransactionSigner,
} from "@heliuslabs/spr";
import { loadPayerKey } from "./persona-withdraw.js";
import { base58Encode } from "../core/link-attestation.js";
import type { VeilSigner } from "../core/signer.js";

// Same memoized Poseidon guard as payments.ts / persona-withdraw.ts.
// ShieldedKeypair.fromKeypair needs the hasher loaded; without this a
// cold server throws KEYPAIR_POSEIDON. Kept local (not imported from
// payments.ts) to avoid a payments <-> signers import cycle.
let poseidonReady: Promise<void> | null = null;
function ensurePoseidon(): Promise<void> {
  poseidonReady ??= initializePoseidon();
  return poseidonReady;
}

export interface ServerPayerSigner extends VeilSigner {
  /** @solana/kit signer for fee-paying (kit bridge, server-only). */
  kitSigner: TransactionSigner;
  /** The shielded keypair behind the payer (for sync/decrypt). */
  shieldedKeypair: ShieldedKeypair;
}

export async function serverPayerSigner(): Promise<ServerPayerSigner> {
  const signing = await loadPayerKey();
  const seed = signing.secretBytes();
  if (seed.length !== 32) {
    throw new Error("The demo server key is not a 32-byte seed.");
  }
  await ensurePoseidon();
  const keypair = ShieldedKeypair.fromKeypair(signing);
  const address = base58Encode(await getPublicKeyAsync(seed));
  return {
    address,
    shieldedKeypair: keypair,
    kitSigner: keypair.toSolanaSigner(),
    async signTransaction(message: Uint8Array): Promise<Uint8Array> {
      return signAsync(message, seed);
    },
    async signMessage(message: Uint8Array): Promise<Uint8Array> {
      return signAsync(message, seed);
    },
  };
}
