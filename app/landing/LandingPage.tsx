"use client";

import { useEffect, useState } from 'react';
import { AppLink, Disclosure, Icon, Reveal, SectionHeading, Wordmark } from './primitives';
import { contexts, demoPurpose, demoSlice, demoSteps, docsUrl, originalVeil, principles, repository, steps, txs, xProfile } from './content';
import './tokens.css';
import './landing.css';
import { Atmosphere, AtmosphereProvider, AtmosphereControl, PhotoPresence } from './atmosphere/Atmosphere';

/** Live status line for the footer, fed client-side from /api/status.
 * Never fakes a green light: a failed fetch renders "Status unavailable". */
function SiteStatus() {
  const [state, setState] = useState<'loading' | 'live' | 'demo' | 'error'>('loading');
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/status')
      .then((r) => r.json())
      .then((d: { mode: 'live' | 'demo'; balanceSol: number | null }) => {
        if (cancelled) return;
        setBalance(d.balanceSol);
        setState(d.mode === 'live' ? 'live' : 'demo');
      })
      .catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; };
  }, []);
  if (state === 'loading') return <span className="vl-status"><span className="vl-status-dot" aria-hidden="true" />CHECKING LIVE STATUS…</span>;
  if (state === 'error') return <span className="vl-status"><span className="vl-status-dot" aria-hidden="true" />STATUS UNAVAILABLE — THE DEMO MAY STILL RUN FROM /APP.</span>;
  if (state === 'demo') return <span className="vl-status vl-status--demo"><span className="vl-status-dot" aria-hidden="true" />DEMO MODE — RUNS LOCALLY UNTIL THE WALLET IS FUNDED WITH DEVNET SOL.</span>;
  return <span className="vl-status vl-status--live"><span className="vl-status-dot" aria-hidden="true" />LIVE — DEVNET{typeof balance === 'number' ? ` · WALLET ${balance} SOL` : ''} · RUNS ON THIS SITE</span>;
}

function Header() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 12);
    update(); window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return <header className="vl-header" data-scrolled={scrolled}><div className="vl-container vl-header-inner"><Wordmark /><nav aria-label="Main navigation"><a href="#philosophy">Philosophy</a><a href="#experience">Experience</a><a href="#flow">Flow</a><a href={docsUrl} target="_blank" rel="noreferrer">Docs<Icon name="arrow-up-right" size={12} /></a><a href={repository} target="_blank" rel="noreferrer">Source<Icon name="arrow-up-right" size={12} /></a></nav><AppLink compact>APP</AppLink></div></header>;
}

function ArchiveArtwork() {
  return <div className="vl-artwork" aria-hidden="true">
    <img className="vl-art-grid" src="/veil/archive-grid.svg" width="800" height="800" alt="" />
    <div className="vl-archive-sheet"><img src="/veil/archival-paper.svg" width="480" height="640" alt="" /><span className="vl-document-caption">DISCLOSURE RECORD<br />PRIVATE ARCHIVE / 001</span></div>
    <PhotoPresence />
    <div className="vl-envelope"><img src="/veil/envelope.svg" width="640" height="420" alt="" /><img className="vl-envelope-seal" src="/veil/wax-seal.svg" width="220" height="220" alt="" /></div>
    <div className="vl-art-note"><span className="vl-micro">SAME PERSON.</span><p>Different contexts.<br /><em>Your terms.</em></p><span className="vl-note-rule" /></div>
    <div className="vl-art-callout"><Icon name="shield-check" size={22} /><div>Reveal only<br /><em>what matters.</em></div><span className="vl-callout-rule" /><span className="vl-micro">LESS EXPOSURE.<br />MORE CHOICE.</span></div>
    <span className="vl-art-index">VEIL / ARCHIVE NO. 001</span>
    <img className="vl-art-registration" src="/veil/registration.svg" width="24" height="24" alt="" />
  </div>;
}

function Hero() {
  return <section className="vl-hero vl-container" aria-labelledby="vl-title"><div className="vl-hero-copy"><p className="vl-eyebrow">INTENT PROTECTED<span className="vl-small-rule" aria-hidden="true" /></p><h1 id="vl-title">Privacy that feels<br /><em>intentional,</em><br />not hidden.</h1><p className="vl-hero-purpose"><span className="vl-purpose-label"><i className="vl-live-dot" aria-hidden="true" />LIVE DEMO</span>{demoPurpose}</p><p className="vl-hero-description">One verified root. One DAILY persona.<br />Confidential by default. Linkable only by consent.</p><div className="vl-demo-strip" aria-label="What this demo does"><div className="vl-demo-strip-head"><span className="vl-micro">WHAT THIS DEMO DOES</span><span className="vl-demo-live"><i className="vl-live-dot" aria-hidden="true" />LIVE ON DEVNET</span></div><ol className="vl-demo-steps">{demoSteps.map((s, i) => <li key={s.action}><span className="vl-demo-step-num">0{i + 1}</span><span className="vl-demo-step-action">{s.action}</span><span className="vl-demo-step-amount">{s.amount}</span></li>)}</ol><p className="vl-demo-balance">Left in your private balance: <b>0.004 SOL</b></p><p className="vl-demo-slice">{demoSlice}</p></div><div className="vl-hero-actions"><AppLink>Run the live demo</AppLink><a className="vl-text-link" href="#experience">Explore the experience<Icon name="arrow-down" size={15} /></a></div><p className="vl-hero-footnote">UNLINK BY DEFAULT. LINK BY CONSENT.</p></div><ArchiveArtwork /></section>;
}

function PrincipleStrip() {
  return <section className="vl-signal" aria-label="VEIL principles"><div className="vl-container vl-signal-grid">{principles.map(p => <div className="vl-signal-item" key={p.label}><Icon name={p.icon} size={27} /><div><h2>{p.label}</h2><p>{p.text}</p></div></div>)}</div></section>;
}

function Philosophy() {
  return <section id="philosophy" className="vl-section vl-container vl-editorial-row" aria-labelledby="vl-philosophy-title"><SectionHeading index="01" label="PHILOSOPHY" id="vl-philosophy-title" title={<>A more{' '}<br />intentional internet.</>}>Privacy is a choice about what crosses a boundary. That choice should be yours.</SectionHeading><div className="vl-philosophy-cards"><Reveal className="vl-principle-card"><Icon name="person" size={30} /><span className="vl-card-number">I</span><h3>Identity</h3><p>One person, many contexts.<br />Not one public profile.</p><div className="vl-mini-personas" aria-hidden="true"><span /><i /><span /><i /><span /></div></Reveal><Reveal className="vl-principle-card"><Icon name="shield" size={30} /><span className="vl-card-number">II</span><h3>Proof</h3><p>Show that an action is allowed.<br />Not everything behind it.</p><div className="vl-mini-proof" aria-hidden="true"><span /><span /><Icon name="check" size={14} /></div></Reveal><Reveal className="vl-principle-card"><Icon name="revoke" size={30} /><span className="vl-card-number">III</span><h3>Control</h3><p>Give access a purpose.<br />Give it an end.</p><div className="vl-mini-authority" aria-hidden="true"><span /><i /><Icon name="clock" size={14} /></div></Reveal></div></section>;
}

function Experience() {
  return <section id="experience" className="vl-section vl-container" aria-labelledby="vl-experience-title"><div className="vl-wide-heading"><SectionHeading index="02" label="EXPERIENCE" id="vl-experience-title" title={<>See what the explorer sees.<br />Then see what you see.</>}>One private payment, from two sides of the key. The left side is public. The right side is yours.</SectionHeading><span className="vl-margin-note">SELECTIVE DISCLOSURE.<br />NOT ALL-OR-NOTHING ACCESS.</span></div><Reveal><div className="vl-preview">
    <div className="vl-preview-top"><span className="vl-preview-label">DAILY · PRIVATE PAYMENT</span><span className="vl-micro">SOLANA DEVNET · LIVE LOOP · 2026-11-29</span></div>
    <div className="vl-preview-body">
      <div className="vl-preview-private">
        <p className="vl-eyebrow">PUBLIC EXPLORER VIEW</p>
        <h3>The amount is not there.</h3>
        <p>Anyone can open the transaction. Sender and recipient are visible. The asset and the amount are encrypted.</p>
        <div className="vl-private-field"><span>Sender / recipient</span><span className="vl-field-value">Visible on the explorer</span></div>
        <div className="vl-private-field"><span>Asset</span><span className="vl-redaction" aria-label="hidden" /></div>
        <div className="vl-private-field"><span>Amount</span><span className="vl-redaction vl-redaction--short" aria-label="hidden" /></div>
      </div>
      <div className="vl-preview-transfer" aria-hidden="true"><span /><Icon name="arrow-right" size={20} /><span /></div>
      <div className="vl-preview-receipt">
        <div className="vl-receipt-head"><span className="vl-micro">VEIL / PRIVATE PAY</span><span className="vl-micro">RECEIPT · DEVNET</span></div>
        <h3>0.003 SOL</h3>
        <dl>
          <div><dt>Payment</dt><dd>0.003 SOL · confidential</dd></div>
          <div><dt>Left in your private balance</dt><dd>0.004 SOL</dd></div>
          <div><dt>Pool program</dt><dd>ring1GaL…ANW</dd></div>
          <div><dt>Network</dt><dd>Solana devnet</dd></div>
        </dl>
        <p className="vl-receipt-note"><Icon name="check" size={12} />Decrypted locally with your viewing key. An approved auditor sees the same.</p>
      </div>
    </div>
    <div className="vl-preview-bottom"><p>Run it yourself — the buttons on /app run the same payment on devnet, about 10 seconds warm.</p><AppLink>Run the live demo</AppLink></div>
  </div></Reveal>
  <div className="vl-txblock">
    <p className="vl-eyebrow">ON-CHAIN PROOF</p>
    <h3>Your receipt.</h3>
    <p className="vl-tx-sub">The payment&rsquo;s paper trail — four real transactions, Solana devnet, 2026-11-29.</p>
    <div className="vl-txlist">{txs.map(tx => <div className="vl-txrow" key={tx.sig}><span className="vl-tx-label">{tx.label}</span><span className="vl-tx-amount">{tx.amount}</span><span className="vl-tx-sig">{tx.sig}</span><a href={tx.href} target="_blank" rel="noreferrer">Explorer<Icon name="arrow-up-right" size={12} /></a></div>)}</div>
    <p className="vl-txnote">Top-up / payment signatures were identified by execution order and the payer&rsquo;s signature history — see README.</p>
  </div></section>;
}

function Flow() {
  return <section id="flow" className="vl-section vl-container vl-editorial-row" aria-labelledby="vl-flow-title"><SectionHeading index="03" label="THE FLOW" id="vl-flow-title" title={<>From intent{' '}<br />to control.</>}>A lunch payment, end to end — top up, pay privately, get change back. Run for real on devnet.</SectionHeading><ol className="vl-steps">{steps.map((step, index) => <li key={step.label}><span className="vl-step-number">0{index + 1}</span><h3>{step.label}</h3><p>{step.text}</p></li>)}</ol></section>;
}

function Contexts() {
  return <section id="contexts" className="vl-section vl-container vl-editorial-row" aria-labelledby="vl-contexts-title"><SectionHeading index="04" label="CONTEXTS" id="vl-contexts-title" title={<>Built for your<br />real life.</>}>Different contexts. A more private you. One persona is built in this demo — the others live in the Midnight baseline.</SectionHeading><div className="vl-philosophy-cards">{contexts.map(c => <Reveal key={c.key} className={`vl-principle-card vl-context-card${c.built ? '' : ' vl-context-card--muted'}`}><Icon name={c.icon} size={30} />{c.built ? <span className="vl-live-badge">LIVE IN THIS DEMO</span> : <span className="vl-card-number">NOT IN THIS DEMO</span>}<h3>{c.label}</h3><p>{c.text}</p></Reveal>)}</div></section>;
}

function Boundaries() {
  return <section id="boundaries" className="vl-section vl-container vl-editorial-row vl-boundaries" aria-labelledby="vl-boundaries-title"><SectionHeading index="05" label="BUILT IN THE OPEN" id="vl-boundaries-title" title={<>Trust needs{' '}<br />clear boundaries.</>}>A research prototype, not a promise of production anonymity. The original VEIL project lives at <a className="vl-inline-link" href={originalVeil} target="_blank" rel="noreferrer">github.com/sapgun/VEIL</a>.</SectionHeading><div className="vl-faq" id="faq" aria-label="Frequently asked questions"><Disclosure question="What did this demo actually run?"><p>The full payment ran for real on Solana devnet, 2026-11-29: open a private wallet, top up 0.01 SOL, pay 0.003 privately, get 0.003 back as change. All four signatures are linked above. The hosted site runs the same payment directly — no local setup needed.</p></Disclosure><Disclosure question="Is this a mixer?"><p>No. The amount is hidden from the public record, but the sender and recipient are visible on the explorer, and an approved auditor can read the amount with the auditor key. VEIL is confidential payment with consent and auditor control — not a way to hide who paid whom, and not a way around KYC/AML.</p></Disclosure><Disclosure question="Is this on mainnet?"><p>No — Solana devnet only, with test SOL. Nothing on this site moves real money, and nothing here is a mainnet product.</p></Disclosure><Disclosure question="Is this anonymous?"><p>No. This is a research prototype built on the Helius Rings example code, which is unaudited and not for production use. It runs on devnet only, with test SOL, and a small anonymity set. VEIL is not a mixer and not a way around KYC/AML — it is confidential payment with auditor and viewing-key control.</p></Disclosure><Disclosure question="What does Veil add over the raw Helius Rings example?"><p>The Rings mechanism is Helius&rsquo;s, unchanged — the same shielded pool, the same Groth16 proofs. Veil adds the DAILY persona, the consent and auditor model, and a live website that runs the payment in your browser. The raw Helius example is scripts you run locally; this is the same cryptography wrapped in a product you can use.</p></Disclosure><Disclosure question="Can I run the payment myself?"><p>Yes. Open /app and press &ldquo;Pay for lunch — 0.003 SOL&rdquo;. About 10 seconds warm on devnet, and the receipt under the buttons is the on-chain proof. No wallet connection or sign-in needed — the demo wallet is funded with devnet SOL.</p></Disclosure><Disclosure question="What is Veil beyond this demo?"><p>This demo is one slice — the DAILY private-pay flow. The full Veil vision is an identity and consent platform: one verified root, separate contexts, selective disclosure, scoped authority — across Daily, API and DeFi. Those live in the Midnight baseline, not in this Solana demo.</p></Disclosure><Disclosure question="Does this reuse Midnight proofs?"><p>No. The Midnight VEIL baseline and this Solana demo share the idea — unlink by default, link only by consent — not the cryptography. Separate flows, separate proofs.</p><a className="vl-inline-link" href={repository} target="_blank" rel="noreferrer">Read the README<Icon name="arrow-up-right" size={14} /></a></Disclosure></div></section>;
}

function FinalCTA() {
  return <section className="vl-final"><div className="vl-container vl-final-inner"><div className="vl-final-art" aria-hidden="true"><img src="/veil/envelope.svg" alt="" width="640" height="420" loading="lazy" /><img className="vl-final-seal" src="/veil/wax-seal.svg" alt="" width="220" height="220" loading="lazy" /></div><div><p className="vl-eyebrow">YOUR IDENTITY. YOUR TERMS.</p><h2>Go straight into the product.</h2></div><AppLink>Run the live demo</AppLink></div></section>;
}

export default function LandingPage() {
  return <AtmosphereProvider><div className="vl-site" data-veil-version="solana-private-pay"><Atmosphere /><a className="vl-skip" href="#vl-main">Skip to content</a><Header /><main id="vl-main"><Hero /><PrincipleStrip /><Philosophy /><Experience /><Flow /><Contexts /><Boundaries /><FinalCTA /></main><footer className="vl-footer-full vl-container">
    <div className="vl-footer-top">
      <div className="vl-footer-brand">
        <Wordmark footer />
        <p className="vl-footer-motto">A MORE INTENTIONAL INTERNET.</p>
        <p className="vl-footer-honest">Demo on Solana devnet. Not a mixer. No real funds. One slice of Veil, built on Helius Rings.</p>
      </div>
      <nav className="vl-footer-nav" aria-label="Footer">
        <div className="vl-footer-col">
          <p className="vl-micro">SITE</p>
          <a href="#philosophy">Philosophy</a>
          <a href="#experience">Experience</a>
          <a href="#flow">Flow</a>
          <a href="#contexts">Contexts</a>
          <a href="#faq">FAQ</a>
        </div>
        <div className="vl-footer-col">
          <p className="vl-micro">PROJECT</p>
          <a href={repository} target="_blank" rel="noreferrer">Source on GitHub<Icon name="arrow-up-right" size={12} /></a>
          <a href={docsUrl} target="_blank" rel="noreferrer">Docs — README<Icon name="arrow-up-right" size={12} /></a>
          <a href={originalVeil} target="_blank" rel="noreferrer">Original VEIL<Icon name="arrow-up-right" size={12} /></a>
          <a href={xProfile} target="_blank" rel="noreferrer">X · @0xSAPGUN<Icon name="arrow-up-right" size={12} /></a>
        </div>
      </nav>
    </div>
    <div className="vl-footer-bottom">
      <SiteStatus />
      <div className="vl-footer-links"><AtmosphereControl /><a href="#boundaries">Honest limits</a><a href="/app">Run the live demo</a></div>
    </div>
  </footer></div></AtmosphereProvider>;
}
