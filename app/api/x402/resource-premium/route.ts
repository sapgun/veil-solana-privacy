import { NextResponse } from "next/server";
import {
  PREMIUM_RESOURCE_PRICE_LAMPORTS,
  x402ResourceGet,
} from "@veil/sdk/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/x402/resource-premium — the over-cap demo resource (0.01 SOL).
 * Same flow as /api/x402/resource, priced above the suggested 0.005 SOL
 * per-payment cap. A persona at the suggested caps never pays for this:
 * the client policy check blocks it before any chain call, and the UI
 * shows the block. That is the point of this endpoint.
 */
const RESOURCE = {
  title: "The premium note",
  body: "This note costs 0.01 SOL — above the 0.005 SOL per-payment cap, so an agent at the suggested caps refuses it before anything touches the chain.",
  price: "0.01 SOL",
  enforcement: "Prototype — app-layer enforced",
};

export async function GET(req: Request) {
  // x402ResourceGet is framework-agnostic (returns { status, body,
  // headers }); this route wraps it into a NextResponse.
  const res = await x402ResourceGet(req, PREMIUM_RESOURCE_PRICE_LAMPORTS, RESOURCE);
  return NextResponse.json(res.body, { status: res.status, headers: res.headers });
}
