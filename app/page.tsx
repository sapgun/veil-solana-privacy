import Link from "next/link";

const TXS = [
  {
    label: "Register private wallet",
    amt: "new shielded wallet",
    sig: "FzA6VS…5jr6Q",
    href: "https://explorer.solana.com/tx/FzA6VSpdXvVRfUG5qWANxaT5gFTXbycFVsJ57zzfv3ZcZXSQCE1ZKw9hAZaYXv48F3jjaa6BJDskP49gng5jr6Q?cluster=devnet",
  },
  {
    label: "Deposit",
    amt: "0.01 SOL · public",
    sig: "7yUoq1…8Ta3J",
    href: "https://explorer.solana.com/tx/7yUoq1QR4fhP2i2WuXnvoSVzhW8VXpbrdX4R5gQtWvHaqTmNamaoUNBzFS6tc7FtFQRbBKmhQvz7mgnS4W8Ta3J?cluster=devnet",
  },
  {
    label: "Confidential transfer",
    amt: "0.003 SOL · hidden",
    sig: "3cCf9F…C1ya3B",
    href: "https://explorer.solana.com/tx/3cCf9FhFzWowdK5NeViK3vSQJw6P2AkfhRVxA6rCNz8p8GKdSYmajofBA1X5wzJwFweKxZt346CF92saC8C1ya3B?cluster=devnet",
  },
  {
    label: "Withdraw",
    amt: "0.003 SOL · public",
    sig: "F3kPXd…sZC6r8",
    href: "https://explorer.solana.com/tx/F3kPXdVPSa9HV4QJtLWGbEmkc3SjpdCw9KtmNdamJFmf5pXuGnJD8tVdfJe38Uekr4FjbyMSNCPdGHTDEsZC6r8?cluster=devnet",
  },
];

export default function Landing() {
  return (
    <main className="wrap">
      <header className="topbar">
        <a className="wordmark" href="/">VEIL</a>
        <div className="right">
          <span className="badge">Dev3pack 2026</span>
          <span className="badge">Solana devnet</span>
          <span className="badge">Research prototype</span>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Confidential Solana payments</p>
          <h1>VEIL Private&nbsp;Pay</h1>
          <p className="tagline">Unlink by Default. Link by Consent.</p>
          <p className="lede">
            One verified root. One DAILY persona for everyday payments — unlinkable
            by default, linkable only when you approve it. Private Solana payments
            with auditor and viewing-key control.
          </p>
          <div className="btnrow">
            <Link className="btn" href="/app">Open the demo app →</Link>
            <a className="btn ghost" href="https://github.com/sapgun/VEIL" target="_blank" rel="noreferrer">
              Original VEIL (Midnight)
            </a>
          </div>
          <p className="hero-note">
            <span className="dot" /> Live on devnet — the loop below ran for real, 2026-11-29.
          </p>
        </div>
        <figure className="hero-img">
          <img src="/veil-teaser-intent-protected.png" alt="VEIL — Intent Protected teaser visual" width={512} height={512} />
          <figcaption>Concept visual — the original VEIL &ldquo;Intent Protected&rdquo; teaser from the Midnight project. Artwork, not the live app: the Solana demo below runs on devnet.</figcaption>
        </figure>
      </section>

      <section className="section">
        <p className="eyebrow">The idea</p>
        <h2>Privacy that feels intentional, not hidden.</h2>
        <p className="section-sub">Three rules from the original VEIL — the Solana demo keeps all three.</p>
        <div className="principles">
          <div className="card principle">
            <h3>Link by Consent</h3>
            <p>Nothing links your payments unless you approve it. Unlinkable by default; one moment of consent reveals one moment — never your whole identity.</p>
          </div>
          <div className="card principle">
            <h3>Minimal Disclosure</h3>
            <p>Reveal only what matters. The public explorer sees sender and recipient — never the asset, never the amount.</p>
          </div>
          <div className="card principle">
            <h3>Scoped Authority</h3>
            <p>An auditor key can reveal amounts to someone you choose. Authority is bounded, and it ends where your consent ends.</p>
          </div>
        </div>
      </section>

      <section className="section">
        <p className="eyebrow">How it works</p>
        <h2>Three steps, one sealed loop.</h2>
        <p className="section-sub">A Groth16 proof moves funds inside the Helius shielded pool — no new chain, no mixer, no trust-me step.</p>
        <div className="steps-grid">
          <div className="card step-card">
            <div className="step-num">01</div>
            <h3>Deposit 0.01 SOL</h3>
            <p>Public SOL moves into your shielded balance. This step is visible — sender, amount, everything.</p>
          </div>
          <div className="card step-card">
            <div className="step-num">02</div>
            <h3>Confidential transfer 0.003 SOL</h3>
            <p>A Groth16 proof moves funds inside the Helius shielded pool. An observer sees sender and recipient — not the asset, not the amount.</p>
          </div>
          <div className="card step-card">
            <div className="step-num">03</div>
            <h3>Withdraw / decrypt</h3>
            <p>Withdraw 0.003 SOL back to a public address, or decrypt your own balance with your viewing key. An auditor key can reveal amounts to someone you choose — nobody else.</p>
          </div>
        </div>
      </section>

      <figure className="concept">
        <img src="/veil-app-ui-vault.png" alt="Original Midnight VEIL vault app mockup" width={512} height={512} />
        <figcaption>Concept visual — the original Midnight VEIL vault mockup (credential vault). The Solana demo moves shielded SOL instead; it does not store ID cards.</figcaption>
      </figure>

      <section className="section">
        <p className="eyebrow">The proof, side by side</p>
        <h2>What an observer sees vs what you see.</h2>
        <p className="section-sub">The same confidential transfer, from two sides of the key.</p>
        <div className="split">
          <div className="card public-view">
            <span className="seal">Sealed</span>
            <h3>Public explorer view</h3>
            <p>Confidential transfer</p>
            <p className="big">amount: ???</p>
            <p>Sender and recipient visible. Asset and amount encrypted. That is the whole point.</p>
          </div>
          <div className="card my-view">
            <span className="seal">Unsealed · yours</span>
            <h3>My view (viewing key)</h3>
            <p>Same transfer, decrypted locally</p>
            <p className="big">0.003 SOL</p>
            <p>Transfer amount, decrypted locally. Shielded balance after the full loop: 0.004 SOL.</p>
          </div>
        </div>
        <p className="motto">Selective disclosure. Not all-or-nothing access. A moment, not your whole identity.</p>
      </section>

      <section className="section">
        <p className="eyebrow">On-chain proof</p>
        <h2>Real transactions — Solana devnet, 2026-11-29.</h2>
        <p className="section-sub">The demo loop ran for real. Every signature below opens in the Solana Explorer.</p>
        <div className="txlist">
          {TXS.map((tx) => (
            <div className="txrow" key={tx.sig}>
              <span className="tx-label">{tx.label}</span>
              <span className="amt">{tx.amt}</span>
              <span className="mono sig">{tx.sig}</span>
              <a href={tx.href} target="_blank" rel="noreferrer">Explorer ↗</a>
            </div>
          ))}
        </div>
        <p className="fine" style={{ marginTop: 12 }}>Deposit / transfer signatures were identified by execution order and the payer&apos;s signature history — see README.</p>
      </section>

      <section className="section">
        <p className="eyebrow">Built on</p>
        <h2>Two projects, one idea.</h2>
        <div className="grid" style={{ marginTop: 24 }}>
          <div className="card"><h3>Helius Privacy Rings</h3><p>Shared shielded pool on Solana. UTXO notes + Groth16 proofs. Program <span className="mono">ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW</span></p></div>
          <div className="card"><h3>VEIL (Midnight)</h3><p>Consent-based linking from the original VEIL project: unlink by default, link only when you approve it. The Solana side extends the same idea — it does not reuse Midnight proofs.</p></div>
        </div>
      </section>

      <footer className="dossier">
        <h3>Honest limits — read before you trust it</h3>
        <p>
          Research prototype, not production anonymity. Built on the
          Helius Rings example code, which is unaudited and not for production use;
          its escrow/swap programs use fixed public test keys. This demo runs on
          Solana devnet only, with test SOL. VEIL is not a mixer and not a way
          around KYC/AML — it is confidential payment with auditor control.
        </p>
      </footer>
    </main>
  );
}
