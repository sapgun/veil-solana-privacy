// veil-sdk/browser — x402 client adapter (design §2.3).
// `veil.x402.fetch()`: a fetch wrapper that pays for a 402 with the VEIL
// private rail, then retries with the payment signature.
//
// Flow: GET -> 402 + PaymentRequired -> pick the VEIL option -> policy
// check FIRST (no chain call when blocked) -> sign the payment payload
// with the persona's device key -> the demo server executes the Rings
// transfer (custodial demo: the funds live under the server payer) ->
// retry with PAYMENT-SIGNATURE -> 200 + receipt.
//
// What is hidden: who paid, and any link to the payer's other activity.
// What is NOT hidden: the price (it is public, it is the negotiation),
// and the amount — the seller decrypts it to verify the payment. The
// buyer is anonymous to the seller unless a link record is presented.
//
// Thin-slice limits, stated honestly:
// - The transfer itself runs on the demo server (/api/x402/pay), because
//   the demo's shielded funds are server-held. The device key only proves
//   the persona authorized the payment. A connected wallet can sign the
//   authorization instead (pass signer: walletAdapterSigner) — the
//   server then verifies the payload against the wallet address — but
//   the wallet does not fund the transfer yet: funding from a wallet
//   needs the DAILY key migration (design §3.4 step 3), which derives a
//   shielded keypair from the wallet without handing the seed to the
//   server. Until then the wallet authorizes, the demo server moves the
//   funds, and the UI says so.
// - The USDC option in the 402 is for standard x402 clients; this
//   adapter only ever picks the VEIL option.
import { VeilError } from "../core/errors.js";
import {
  canonicalPaymentPayload,
  randomNonce,
  signPaymentPayload,
  signPaymentPayloadWithSigner,
} from "../core/x402-payload.js";
import type { VeilSigner } from "../core/signer.js";
import {
  canSpend,
  recordSpend,
  type PersonaProfile,
} from "../core/persona-policy.js";
import { CAP_ENFORCEMENT_LABEL } from "../core/veil-ring-policy.js";
import type { LinkRecord } from "../core/link-attestation.js";

export const X402_VERSION = 2;
export const DEVNET_CAIP2 = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
export const SOL_MINT_ADDRESS =
  "So11111111111111111111111111111111111111112";
export const USDC_DEVNET_MINT =
  "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDnc";

export interface VeilPaymentOption {
  scheme: "exact";
  network: string;
  amount: string; // base units, decimal string
  asset: string;
  payTo: string; // seller shielded address, solanaAddress form (display)
  settlement: "veil-private";
  /** base64, ShieldedAddress.toBytes() (99 bytes, SHIELDED_ADDRESS_LENGTH).
   * payTo alone cannot fund a shielded transfer — solanaAddress() is a
   * one-way derivative of the full address, so the full bytes travel in
   * this extension field. */
  veilShieldedAddress: string;
  description?: string;
}

export interface StandardPaymentOption {
  scheme: "exact";
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  settlement?: string;
  description?: string;
}

export type PaymentOption = VeilPaymentOption | StandardPaymentOption;

export interface PaymentRequired {
  x402Version: 2;
  accepted: PaymentOption[];
  error?: string;
}

function b64decode(input: string): Uint8Array {
  const s = atob(input);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function isVeilOption(option: PaymentOption): option is VeilPaymentOption {
  return (option as VeilPaymentOption).settlement === "veil-private";
}

/**
 * Read the PaymentRequired out of a 402: the `payment-required` header
 * (base64 JSON, x402 V2) first, the JSON body's `paymentRequired` as a
 * fallback for debuggability.
 */
export async function parsePaymentRequired(
  res: Response,
): Promise<PaymentRequired> {
  const header = res.headers.get("payment-required");
  if (header) {
    try {
      const parsed = JSON.parse(
        new TextDecoder().decode(b64decode(header.trim())),
      ) as PaymentRequired;
      if (parsed && Array.isArray(parsed.accepted)) return parsed;
    } catch {
      // Fall through to the body.
    }
  }
  try {
    const body = (await res.clone().json()) as {
      paymentRequired?: PaymentRequired;
    };
    if (body?.paymentRequired && Array.isArray(body.paymentRequired.accepted)) {
      return body.paymentRequired;
    }
  } catch {
    // No usable body.
  }
  throw new VeilError(
    "SETTLEMENT_FAILED",
    "The server answered 402 without a PaymentRequired to pay.",
  );
}

export function selectVeilOption(
  paymentRequired: PaymentRequired,
): VeilPaymentOption {
  const option = paymentRequired.accepted.find(isVeilOption);
  if (!option) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "This resource has no VEIL payment option.",
    );
  }
  if (!option.veilShieldedAddress) {
    // payTo alone cannot fund a shielded transfer: the full shielded
    // address (99 bytes) must travel in the option. Without it, refuse
    // rather than guess.
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "The VEIL option has no shielded address — the seller must publish the full shielded address, not just its display form.",
    );
  }
  return option;
}

export interface VeilReceipt {
  signature: string;
  slot: number | null;
  amountLamports: number;
  /** The amount the seller decrypted from the transfer. Null when the
   * server could not decrypt (the payment still landed — see the tx). */
  decryptedAmountLamports: number | null;
  /** True when a link record was presented and verified, false when one
   * was presented and failed, null when none was presented. */
  linkVerified: boolean | null;
  resource: unknown;
}

export interface X402FetchOptions {  persona: PersonaProfile;
  /** Present a link consent record with the payment (optional — a payment
   * without one is simply anonymous). */
  presentLink?: LinkRecord | null;
  fetchFn?: typeof fetch;
  /** Custodial-demo execution endpoint. Default "/api/x402/pay". */
  payEndpoint?: string;
  /** Sign the payment payload with this signer instead of the persona's
   * device seed — e.g. a connected wallet (WalletAdapterSigner). The
   * presented persona address becomes the signer's address, so the
   * server verifies the payload signature against the wallet. The
   * policy check above still runs first and is unchanged: the signer
   * never changes what the persona is allowed to spend. The transfer
   * itself still executes on the demo server (custodial demo) — the
   * wallet authorizes the payment, it does not fund it yet. */
  signer?: VeilSigner;
}

export interface X402FetchResult {
  response: Response;
  /** Null when the resource needed no payment. */
  receipt: VeilReceipt | null;
  /** The profile with the spend recorded, when a payment landed. The
   * caller saves the store — the adapter never touches storage. */
  updatedPersona: PersonaProfile | null;
}

/**
 * Fetch a resource, paying with the VEIL private rail when it answers 402.
 * Policy is checked BEFORE anything touches the chain: an over-cap
 * payment stops here with POLICY_CAP_EXCEEDED and leaves nothing on
 * chain. Throws VeilError on every failure path.
 */
export async function fetchWithVeilPayment(
  url: string,
  opts: X402FetchOptions,
): Promise<X402FetchResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const payEndpoint = opts.payEndpoint ?? "/api/x402/pay";
  // The payload binds the payment to the resource PATH. The server
  // re-derives the canonical form from the request pathname, so an
  // absolute URL is reduced to its path here — otherwise the two sides
  // would sign different strings.
  const resourceUrl = url.startsWith("/") ? url : new URL(url).pathname;
  const first = await fetchFn(url);
  if (first.status !== 402) {
    return { response: first, receipt: null, updatedPersona: null };
  }

  const paymentRequired = await parsePaymentRequired(first);
  const option = selectVeilOption(paymentRequired);
  const amountLamports = Number(option.amount);
  if (!Number.isInteger(amountLamports) || amountLamports <= 0) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "The VEIL option carries no usable amount.",
    );
  }

  // Policy first: the persona's pre-agreed scope. A blocked payment
  // never reaches the chain.
  const check = canSpend(opts.persona, amountLamports, Date.now());
  if (!check.ok) {
    throw new VeilError(
      "POLICY_CAP_EXCEEDED",
      check.reason ?? "Over the cap for this persona.",
      `${CAP_ENFORCEMENT_LABEL} — the check ran on this device before any payment was attempted.`,
    );
  }
  // Who signs the authorization: a connected wallet signs with its own
  // key (the presented persona address is then the wallet address);
  // otherwise the persona's device seed signs. Either way the policy
  // check above already ran — the signer never changes the caps.
  const personaAddress = opts.signer
    ? opts.signer.address
    : opts.persona.shieldedSolanaAddress;
  const nonce = randomNonce();
  const canonical = canonicalPaymentPayload({
    resourceUrl,
    amountLamports,
    recipientShieldedAddressB64: option.veilShieldedAddress,
    nonce,
  });
  let payloadSignature: string;
  if (opts.signer) {
    payloadSignature = await signPaymentPayloadWithSigner(
      opts.signer,
      canonical,
    );
  } else {
    if (!opts.persona.seedBase64) {
      throw new VeilError(
        "WALLET_NOT_CONNECTED",
        "This persona has no device key to sign the payment with.",
      );
    }
    const seed = b64decode(opts.persona.seedBase64);
    if (seed.length !== 32) {
      throw new VeilError(
        "WALLET_NOT_CONNECTED",
        "This persona's device key is not usable.",
      );
    }
    payloadSignature = await signPaymentPayload(seed, canonical);
  }

  // Custodial demo: the server holds the demo funds, so it executes the
  // transfer. The payload signature above is the persona's authorization.
  const payRes = await fetchFn(payEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      amountLamports,
      recipientShieldedAddress: option.veilShieldedAddress,
      personaId: opts.persona.id,
      personaAddress,
      payloadSignature,
      nonce,
      resourceUrl,
    }),
  });
  const payBody = (await payRes.json().catch(() => null)) as {
    ok?: boolean;
    signature?: string;
    slot?: number;
    error?: string;
    code?: string;
  } | null;
  if (!payRes.ok || !payBody?.ok || !payBody.signature) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      payBody?.error ?? "The demo server couldn't execute the payment.",
    );
  }

  const payload = {
    signature: payBody.signature,
    slot: payBody.slot ?? null,
    personaAddress,
    payloadSignature,
    nonce,
    ...(opts.presentLink ? { linkRecord: opts.presentLink } : {}),
  };
  const retry = await fetchFn(url, {
    headers: {
      "payment-signature": btoa(
        JSON.stringify({
          x402Version: X402_VERSION,
          scheme: "exact",
          network: option.network,
          payload,
        }),
      ),
    },
  });
  if (retry.status !== 200) {
    const errBody = (await retry.clone().json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new VeilError(
      "SETTLEMENT_FAILED",
      errBody?.error ??
        `The server did not accept the payment (HTTP ${retry.status}). The transfer itself landed on-chain — see the transaction.`,
    );
  }
  const receiptBody = (await retry.clone().json()) as {
    resource?: unknown;
    receipt?: {
      signature?: string;
      decryptedAmountLamports?: number | null;
      linkVerified?: boolean | null;
    };
  };
  const receipt: VeilReceipt = {
    signature: payBody.signature,
    slot: payBody.slot ?? null,
    amountLamports,
    decryptedAmountLamports:
      receiptBody?.receipt?.decryptedAmountLamports ?? null,
    linkVerified: receiptBody?.receipt?.linkVerified ?? null,
    resource: receiptBody?.resource ?? null,
  };
  const updatedPersona = recordSpend(
    opts.persona,
    amountLamports,
    payBody.signature,
    Date.now(),
  );
  return { response: retry, receipt, updatedPersona };
}
