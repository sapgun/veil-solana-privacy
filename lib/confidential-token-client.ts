// Client-safe constants and types for the Stage B confidential-token
// section. The server module (lib/confidential-token.ts) holds the keys and
// the run logic; this file only carries what the browser needs to render.
export const CT_MINT =
  "A5BSiutugmQUQqwRZfd86uxA6iaEuNLxFkirfp5gHuPT";
export const CT_AUDITOR_ELGAMAL_PUBKEY =
  "9VSMWhAvUXsG3RnVDAvDnbCj96sAVLGWho9bmjcGx6kM";
export const CT_DECIMALS = 6;
export const CT_DEPOSIT_TOKENS = "100";
export const CT_TRANSFER_TOKENS = "10";
export const CT_WITHDRAW_TOKENS = "10";
export const CT_SOURCE_TOKEN =
  "GD1iUPv9obAAEsWnGFwE7ed8BimtZySq6XqTgaUAFRtH";

export interface CtReceipt {
  mint: string;
  sourceToken: string;
  recipientToken: string;
  recipientOwner: string;
  depositSig: string;
  transferSigs: string[];
  transferSig: string;
  withdrawSig: string;
  auditorDecryptedTokens: string;
  auditorElgamalPubkey: string;
  sourcePublicTokensAfter: string;
  sourceConfidentialAvailableAfter: string;
  recipientConfidentialAvailableAfter: string;
  recipientPublicTokensAfter: string;
  log: string[];
}

export interface CtState {
  mint: string;
  decimals: number;
  auditorElgamalPubkey: string;
  sourceToken: string;
  sourcePublicTokens: string;
  sourceConfidentialAvailable: string;
  sourceConfidentialPending: string;
}
