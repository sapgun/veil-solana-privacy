import type { Metadata } from "next";
import "./globals.css";
import "./landing/tokens.css";
import "./landing/landing.css";
import "./landing/atmosphere/atmosphere.css";

export const metadata: Metadata = {
  title: "VEIL Private Pay — Confidential Solana Payments",
  description:
    "Private Solana payments with auditor and viewing-key control. Deposit, transfer confidentially, withdraw. Unlink by Default. Link by Consent.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
