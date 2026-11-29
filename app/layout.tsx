import type { Metadata } from "next";
import "./globals.css";
import "./landing/tokens.css";
import "./landing/landing.css";
import "./landing/atmosphere/atmosphere.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://veil-solana-privacy.vercel.app"),
  title: "VEIL Private Pay — Confidential Solana Payments",
  description:
    "Imagine paying for lunch: top up, pay privately, get change back — with no amount on the public record. Unlink by Default. Link by Consent.",
  openGraph: {
    title: "VEIL Private Pay — Confidential Solana Payments",
    description:
      "Imagine paying for lunch: top up, pay privately, get change back — with no amount on the public record. A live demo on Solana devnet.",
    url: "https://veil-solana-privacy.vercel.app",
    siteName: "VEIL Private Pay",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "VEIL Private Pay — Confidential Solana Payments",
    description:
      "Imagine paying for lunch: top up, pay privately, get change back — with no amount on the public record. A live demo on Solana devnet.",
  },
  icons: { icon: "/veil/favicon.svg" },
};

export const viewport = { themeColor: "#111111" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
