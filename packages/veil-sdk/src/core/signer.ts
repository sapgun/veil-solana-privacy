// veil-sdk/core — VeilSigner (design §3.2).
// The "who signs" abstraction. Every execution path in the SDK signs
// through this interface and never touches a seed directly. Three
// implementations exist (in order): ServerPayerSigner (custodial demo),
// WalletAdapterSigner (user wallet, browser/wallet.ts), DeviceKeySigner
// (device persona seed).
export interface VeilSigner {
  /** Solana address of the signer (fee payer + transaction signer). */
  address: string;
  /** Sign a transaction message. The secret never leaves the signer. */
  signTransaction(message: Uint8Array): Promise<Uint8Array>;
  /** Sign an arbitrary message (link record hash, x402 payment payload). */
  signMessage(message: Uint8Array): Promise<Uint8Array>;
}

// Implementations (design §3.2): ServerPayerSigner (server/signers.ts,
// custodial demo), WalletAdapterSigner (browser/wallet.ts, user wallet
// over the Wallet Standard), DeviceKeySigner (browser/signers.ts, device
// persona seed).
