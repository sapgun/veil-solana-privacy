import { NextResponse } from "next/server";
import {
  DEMO_RESOURCE_PRICE_LAMPORTS,
  x402ResourceGet,
} from "@veil/sdk/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/x402/resource — the demo paid resource (0.001 SOL).
 * No PAYMENT-SIGNATURE header -> 402 + PaymentRequired (VEIL option +
 * USDC option). With a valid VEIL payment -> 200 + the resource and a
 * receipt (the seller-decrypted amount is the price, by verification).
 * The resource is a note the agent unlocks by paying privately: the
 * price is public, the payer is not.
 */
const RESOURCE = {
  title: "The private note",
  body: "You paid 0.001 SOL without revealing who you are. The seller knows the exact amount arrived — and nothing else about you.",
  price: "0.001 SOL",
  enforcement: "Prototype — app-layer enforced",
};

export async function GET(req: Request) {
  // x402ResourceGet is framework-agnostic (returns { status, body,
  // headers }); this route wraps it into a NextResponse.
  const res = await x402ResourceGet(req, DEMO_RESOURCE_PRICE_LAMPORTS, RESOURCE);
  return NextResponse.json(res.body, { status: res.status, headers: res.headers });
}
