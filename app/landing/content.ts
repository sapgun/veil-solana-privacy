import type { IconName } from './icon-paths';
import { CAP_ENFORCEMENT_LABEL } from '../../lib/veil-ring-policy';

export const repository = 'https://github.com/sapgun/veil-solana-privacy';
export const originalVeil = 'https://github.com/sapgun/VEIL';
export const docsUrl = 'https://github.com/sapgun/veil-solana-privacy#readme';
export const xProfile = 'https://x.com/0xSAPGUN';

/** Plain-language purpose line, shown directly under the hero headline.
 * The lunch is an illustrative scenario — the money is devnet demo funds. */
export const demoPurpose = 'Imagine paying for lunch: top up 0.01 SOL, pay 0.003 privately, get 0.003 back as change — with no amount on the public record.';

/** The three amounts the demo moves, as actions in a day. */
export const demoSteps = [
  { action: 'Top up', amount: '0.01 SOL' },
  { action: 'Pay privately', amount: '0.003 SOL' },
  { action: 'Change back', amount: '0.003 SOL' },
];

/** Honest framing: this demo is one slice of Veil, not all of it. */
export const demoSlice = 'One slice of Veil: the DAILY private-pay flow, built on Helius Rings. Veil adds the persona, the consent and auditor model, and live web execution — the Rings mechanism itself is Helius\u2019s.';

export const principles: { icon: IconName; label: string; text: string }[] = [
  { icon: 'eye-off', label: 'UNLINK BY DEFAULT', text: 'Separate contexts. One private root.' },
  { icon: 'users', label: 'LINK BY CONSENT', text: 'You decide what connects.' },
  { icon: 'shield', label: 'MINIMAL DISCLOSURE', text: 'Share only what a moment needs.' },
  { icon: 'clock', label: 'SCOPED AUTHORITY', text: 'Set a limit. Keep an exit.' },
];

/** The real demo loop, run on Solana devnet 2026-11-29 — framed as a day's payment. */
export const steps = [
  { label: 'Open your private wallet', text: 'Your DAILY persona gets a shielded wallet in the Helius pool — separate from your public identity by default.' },
  { label: 'Top up 0.01 SOL', text: 'Move 0.01 SOL into your private balance. The top-up itself is public — this step is visible.' },
  { label: 'Pay 0.003 privately', text: 'Imagine lunch: a Groth16 proof moves 0.003 SOL inside the pool. The explorer sees sender and recipient — never the amount.' },
  { label: 'Get 0.003 back as change', text: 'Back to a public address. 0.004 SOL stays in your private balance.' },
];

export const txs: { label: string; amount: string; sig: string; href: string }[] = [
  {
    label: 'Private wallet opened',
    amount: 'new shielded wallet',
    sig: 'FzA6VS…5jr6Q',
    href: 'https://explorer.solana.com/tx/FzA6VSpdXvVRfUG5qWANxaT5gFTXbycFVsJ57zzfv3ZcZXSQCE1ZKw9hAZaYXv48F3jjaa6BJDskP49gng5jr6Q?cluster=devnet',
  },
  {
    label: 'Top up',
    amount: '0.01 SOL · public',
    sig: '7yUoq1…8Ta3J',
    href: 'https://explorer.solana.com/tx/7yUoq1QR4fhP2i2WuXnvoSVzhW8VXpbrdX4R5gQtWvHaqTmNamaoUNBzFS6tc7FtFQRbBKmhQvz7mgnS4W8Ta3J?cluster=devnet',
  },
  {
    label: 'Lunch payment',
    amount: '0.003 SOL · hidden',
    sig: '3cCf9F…C1ya3B',
    href: 'https://explorer.solana.com/tx/3cCf9FhFzWowdK5NeViK3vSQJw6P2AkfhRVxA6rCNz8p8GKdSYmajofBA1X5wzJwFweKxZt346CF92saC8C1ya3B?cluster=devnet',
  },
  {
    label: 'Change back',
    amount: '0.003 SOL · public',
    sig: 'F3kPXd…sZC6r8',
    href: 'https://explorer.solana.com/tx/F3kPXdVPSa9HV4QJtLWGbEmkc3SjpdCw9KtmNdamJFmf5pXuGnJD8tVdfJe38Uekr4FjbyMSNCPdGHTDEsZC6r8?cluster=devnet',
  },
];

export const contexts = [
  { key: 'daily', label: 'Daily', icon: 'briefcase' as const, built: true, text: 'Everyday payments, confidential. Top up, pay privately, get change back — live in this demo on devnet.' },
  { key: 'api', label: 'API', icon: 'code' as const, built: "prototype", text: `Agent persona prototype: create one on the /app page — a spy codename with spending caps. ${CAP_ENFORCEMENT_LABEL}. Demo only, devnet SOL.` },
  { key: 'defi', label: 'DeFi', icon: 'cube' as const, built: false, text: 'Lives in the Midnight baseline. No Solana adapter in this demo.' },
] as const;
