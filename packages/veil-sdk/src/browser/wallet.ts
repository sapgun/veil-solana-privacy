// veil-sdk/browser — WalletAdapterSigner (design §3.2, step 2 of §3.4).
// The third VeilSigner: the user's connected wallet (Phantom, Solflare,
// Backpack) over the Solana Wallet Standard. The wallet signs inside
// itself; the seed never enters this code, never reaches the server, and
// is never stored. That is the whole point of this file.
//
// What the wallet signs here:
// - Link consent records: the DAILY side (replaces /api/link-sign when a
//   wallet is connected). The record verifies against the wallet address.
// - x402 payment payloads: when the caller passes the signer to
//   fetchWithVeilPayment, the payload signature verifies against the
//   wallet address on the server.
//
// What the wallet does NOT do yet (honest limit, design §3.4 step 3):
// shielded fund movement still runs on the custodial demo server. A
// Rings transfer needs the shielded keypair, and deriving one from a
// wallet without handing the seed to the server needs a seed-derivation
// design decision (sign a domain-separated message, use the signature as
// seed material) plus browser-side proving. Until that step lands, the
// UI says so: "wallet signs, demo server still moves the funds."
//
// Feature mapping (Wallet Standard, @solana/wallet-standard-features
// 1.5.0 — read from the installed package, 2026-11-30):
// - solana:signMessage v1.0.0/1.1.0: { account, message } -> { signedMessage,
//   signature }. The spec lets the wallet modify the message before
//   signing, so signMessage VERIFIES the returned signature against the
//   exact input bytes with the wallet's public key first. If the wallet
//   prefixed or changed the message, the signature does not verify
//   against what VEIL's verifier will check, and this throws instead of
//   producing a record that fails later.
// - solana:signTransaction v1.0.0: { account, transaction: Uint8Array }
//   -> { signedTransaction: Uint8Array }. The input is a serialized
//   TRANSACTION (wire bytes), not a message. VeilSigner.signTransaction
//   takes compiled message bytes, so the adapter wraps them in an
//   unsigned wire transaction ([0x01][64 zero bytes][message]), asks the
//   wallet to sign, and extracts the first signature. The extracted
//   signature is verified locally before it is returned.
// - standard:connect / standard:disconnect: plain spec strings; the
//   packages do not export constants for them.
import { verifyAsync } from "@noble/ed25519";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/core";
import {
  SolanaSignMessage,
  SolanaSignTransaction,
} from "@solana/wallet-standard-features";
import {
  type Address,
  type SignatureBytes,
  type SignatureDictionary,
  type Transaction,
  type TransactionPartialSigner,
} from "@solana/kit";
import { VeilError } from "../core/errors.js";
import type { VeilSigner } from "../core/signer.js";

export const STANDARD_CONNECT = "standard:connect";
export const STANDARD_DISCONNECT = "standard:disconnect";

/** Wallets the adapter is built for. All three register over the Wallet
 * Standard; the adapter never special-cases a wallet by name. */
export const SUPPORTED_WALLET_NAMES = ["Phantom", "Solflare", "Backpack"];

/** Note carried on link records whose DAILY side the wallet signed. */
export const WALLET_LINK_NOTE =
  "DAILY signature made by the user's connected wallet — the demo server never held this key. " +
  "Verification key is the wallet address. Shielded fund movement still runs on the custodial demo server.";

type SignMessageFeature = {
  version: "1.0.0" | "1.1.0";
  signMessage: (input: {
    account: WalletAccount;
    message: Uint8Array;
  }) => Promise<
    readonly {
      signedMessage: Uint8Array;
      signature: Uint8Array;
      signatureType?: "ed25519";
    }[]
  >;
};

type SignTransactionFeature = {
  version: "1.0.0";
  supportedTransactionVersions: readonly ("legacy" | 0 | 1)[];
  signTransaction: (input: {
    account: WalletAccount;
    transaction: Uint8Array;
    chain?: string;
  }) => Promise<readonly { signedTransaction: Uint8Array }[]>;
};

type ConnectFeature = {
  version: "1.0.0";
  connect: (input?: {
    silent?: boolean;
  }) => Promise<{ accounts: readonly WalletAccount[] }>;
};

type DisconnectFeature = {
  version: "1.0.0";
  disconnect: () => Promise<void>;
};

function walletError(message: string): VeilError {
  return new VeilError("WALLET_NOT_CONNECTED", message);
}

function signMessageFeature(wallet: Wallet): SignMessageFeature | null {
  const feature = (
    wallet.features as Record<string, unknown>
  )[SolanaSignMessage] as SignMessageFeature | undefined;
  return feature && typeof feature.signMessage === "function"
    ? feature
    : null;
}

function signTransactionFeature(
  wallet: Wallet,
): SignTransactionFeature | null {
  const feature = (
    wallet.features as Record<string, unknown>
  )[SolanaSignTransaction] as SignTransactionFeature | undefined;
  return feature && typeof feature.signTransaction === "function"
    ? feature
    : null;
}

/** A wallet VEIL can use: it can connect and it can sign messages. */
export function supportsVeilWallet(wallet: Wallet): boolean {
  const connect = (wallet.features as Record<string, unknown>)[
    STANDARD_CONNECT
  ] as ConnectFeature | undefined;
  return (
    typeof connect?.connect === "function" && signMessageFeature(wallet) !== null
  );
}

/** All wallets the browser has registered (Phantom, Solflare, Backpack
 * register themselves when their extension/app is present). Empty when
 * no wallet is installed — not an error, the demo runs without one. */
export function getRegisteredWallets(): Wallet[] {
  try {
    return [...getWallets().get()];
  } catch {
    // No window / no registry (Node, SSR): no wallets, not a crash.
    return [];
  }
}

export interface WalletAdapterSigner extends VeilSigner {
  /** The Wallet Standard wallet behind this signer. */
  wallet: Wallet;
  /** The connected account (its address is the signer address). */
  account: WalletAccount;
  /** @solana/kit signer bridge: lets kit execution paths (e.g.
   * signTransactionMessageWithSigners) use the wallet as a signer. It
   * is a TransactionPartialSigner — kit hands it compiled Transactions
   * and it returns one signature dictionary per transaction. The Rings
   * transfer itself still runs on the demo server — see the module
   * header — this bridge is for the fee-payer step that follows the
   * DAILY key migration (design §3.4 step 3). */
  kitSigner: TransactionPartialSigner;
}

/**
 * Wrap a Wallet Standard wallet as a VeilSigner. The account defaults
 * to the wallet's first account. Requires solana:signMessage — a wallet
 * that cannot sign messages cannot sign VEIL records or payloads.
 * solana:signTransaction is checked when signTransaction is called, not
 * here, so a message-only wallet still works for link records.
 */
export function walletAdapterSigner(
  wallet: Wallet,
  account?: WalletAccount,
): WalletAdapterSigner {
  const chosen = account ?? wallet.accounts[0];
  if (!chosen) {
    throw walletError(
      `${wallet.name} has no account to sign with — connect it first.`,
    );
  }
  if (!signMessageFeature(wallet)) {
    throw walletError(
      `${wallet.name} does not expose solana:signMessage, so it cannot sign VEIL records or payment payloads.`,
    );
  }
  const address = chosen.address;
  const publicKey = new Uint8Array(chosen.publicKey);

  async function signMessage(message: Uint8Array): Promise<Uint8Array> {
    const feature = signMessageFeature(wallet);
    if (!feature) {
      throw walletError(
        `${wallet.name} does not expose solana:signMessage.`,
      );
    }
    let outputs;
    try {
      outputs = await feature.signMessage({ account: chosen, message });
    } catch (err) {
      throw walletError(
        `${wallet.name} refused to sign: ${(err as Error)?.message ?? "unknown error"}`,
      );
    }
    const out = outputs?.[0];
    if (!out || out.signature.length !== 64) {
      throw walletError(
        `${wallet.name} did not return a usable signature.`,
      );
    }
    // The spec lets the wallet modify the message before signing. VEIL's
    // verifiers check the exact bytes we asked for, so a signature over
    // anything else is useless — fail here, loudly, instead of handing
    // the caller a record that will not verify.
    if (!bytesEqual(out.signedMessage, message)) {
      throw walletError(
        `${wallet.name} signed different bytes than the ones VEIL asked for — the signature would not verify.`,
      );
    }
    const ok = await verifyAsync(out.signature, message, publicKey).catch(
      () => false,
    );
    if (!ok) {
      throw walletError(
        `The signature ${wallet.name} returned does not verify against its own public key.`,
      );
    }
    return new Uint8Array(out.signature);
  }

  async function signTransaction(message: Uint8Array): Promise<Uint8Array> {
    const feature = signTransactionFeature(wallet);
    if (!feature) {
      throw walletError(
        `${wallet.name} does not expose solana:signTransaction, so it cannot sign transactions.`,
      );
    }
    // VeilSigner signs compiled message bytes; the wallet signs a
    // serialized transaction. Wrap the message in an unsigned wire
    // transaction: [signature count = 1][64 zero bytes][message].
    const unsigned = new Uint8Array(1 + 64 + message.length);
    unsigned[0] = 1;
    unsigned.set(message, 1 + 64);
    let signed: Uint8Array;
    try {
      const outputs = await feature.signTransaction({
        account: chosen,
        transaction: unsigned,
      });
      signed = outputs?.[0]?.signedTransaction;
    } catch (err) {
      throw walletError(
        `${wallet.name} refused to sign the transaction: ${(err as Error)?.message ?? "unknown error"}`,
      );
    }
    if (!signed || signed.length < 1 + 64) {
      throw walletError(
        `${wallet.name} did not return a signed transaction.`,
      );
    }
    const signature = extractFirstSignature(signed);
    const ok = await verifyAsync(signature, message, publicKey).catch(
      () => false,
    );
    if (!ok) {
      throw walletError(
        `The transaction signature ${wallet.name} returned does not verify against the transaction message.`,
      );
    }
    return signature;
  }

  // kit bridge: a TransactionPartialSigner. kit hands it compiled
  // Transactions (messageBytes + the signatures collected so far) and
  // it returns one signature dictionary per transaction. The message
  // bytes are exactly what signTransaction signs, so the wallet signs
  // the same bytes kit will submit.
  const kitSigner: TransactionPartialSigner = {
    address: address as Address,
    async signTransactions(
      transactions: readonly Transaction[],
    ): Promise<readonly SignatureDictionary[]> {
      return Promise.all(
        transactions.map(async (tx) => {
          const signature = await signTransaction(
            new Uint8Array(tx.messageBytes),
          );
          return {
            [address as Address]: signature as SignatureBytes,
          };
        }),
      );
    },
  };

  return {
    address,
    wallet,
    account: chosen,
    kitSigner,
    signTransaction,
    signMessage,
  };
}

/** Connect a registered wallet and wrap it as a VeilSigner. Throws
 * WALLET_NOT_CONNECTED when the wallet refuses or has no account. */
export async function connectWallet(
  wallet: Wallet,
): Promise<WalletAdapterSigner> {
  const connect = (wallet.features as Record<string, unknown>)[
    STANDARD_CONNECT
  ] as ConnectFeature | undefined;
  if (typeof connect?.connect !== "function") {
    throw walletError(`${wallet.name} cannot connect over the Wallet Standard.`);
  }
  let accounts: readonly WalletAccount[];
  try {
    ({ accounts } = await connect.connect());
  } catch (err) {
    throw walletError(
      `${wallet.name} connection was refused: ${(err as Error)?.message ?? "unknown error"}`,
    );
  }
  const account = accounts?.[0];
  if (!account) {
    throw walletError(`${wallet.name} connected but exposed no account.`);
  }
  return walletAdapterSigner(wallet, account);
}

/** Disconnect a wallet when it offers standard:disconnect. Best effort —
 * a wallet without the feature simply stays connected. */
export async function disconnectWallet(wallet: Wallet): Promise<void> {
  const disconnect = (wallet.features as Record<string, unknown>)[
    STANDARD_DISCONNECT
  ] as DisconnectFeature | undefined;
  if (typeof disconnect?.disconnect === "function") {
    await disconnect.disconnect().catch(() => undefined);
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** First signature out of a serialized transaction's wire bytes:
 * [compact-u16 signature count][signatures…][message]. */
export function extractFirstSignature(signedTransaction: Uint8Array): Uint8Array {
  let offset = 0;
  let count = 0;
  let shift = 0;
  // Compact-u16 (LEB128, at most 3 bytes for a signature count).
  for (let i = 0; i < 3; i++) {
    const byte = signedTransaction[offset++];
    if (byte === undefined) {
      throw walletError("The signed transaction is too short to hold a signature.");
    }
    count |= (byte & 0x7f) << shift;
    shift += 7;
    if ((byte & 0x80) === 0) break;
  }
  if (count < 1) {
    throw walletError("The signed transaction carries no signature.");
  }
  const signature = signedTransaction.slice(offset, offset + 64);
  if (signature.length !== 64) {
    throw walletError("The signed transaction's first signature is incomplete.");
  }
  return new Uint8Array(signature);
}
