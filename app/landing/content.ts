import type { IconName } from './icon-paths';

export const repository = 'https://github.com/sapgun/veil-solana-privacy';
export const originalVeil = 'https://github.com/sapgun/VEIL';

export const principles: { icon: IconName; label: string; text: string }[] = [
  { icon: 'eye-off', label: 'UNLINK BY DEFAULT', text: 'Separate contexts. One private root.' },
  { icon: 'users', label: 'LINK BY CONSENT', text: 'You decide what connects.' },
  { icon: 'shield', label: 'MINIMAL DISCLOSURE', text: 'Share only what a moment needs.' },
  { icon: 'clock', label: 'SCOPED AUTHORITY', text: 'Set a limit. Keep an exit.' },
];

/** The real demo loop, run on Solana devnet 2026-11-29. */
export const steps = [
  { label: 'Register a private wallet', text: 'A new shielded wallet is registered in the Helius pool. One DAILY persona, unlinkable by default.' },
  { label: 'Deposit 0.01 SOL', text: 'Public SOL moves into the shielded balance. Sender and amount are visible — this step is public.' },
  { label: 'Confidential transfer 0.003 SOL', text: 'A Groth16 proof moves funds inside the pool. The explorer sees sender and recipient — never the amount.' },
  { label: 'Withdraw 0.003 SOL', text: 'Back to a public address. Shielded balance left after the loop: 0.004 SOL.' },
];

export const txs: { label: string; amount: string; sig: string; href: string }[] = [
  {
    label: 'Register private wallet',
    amount: 'new shielded wallet',
    sig: 'FzA6VS…5jr6Q',
    href: 'https://explorer.solana.com/tx/FzA6VSpdXvVRfUG5qWANxaT5gFTXbycFVsJ57zzfv3ZcZXSQCE1ZKw9hAZaYXv48F3jjaa6BJDskP49gng5jr6Q?cluster=devnet',
  },
  {
    label: 'Deposit',
    amount: '0.01 SOL · public',
    sig: '7yUoq1…8Ta3J',
    href: 'https://explorer.solana.com/tx/7yUoq1QR4fhP2i2WuXnvoSVzhW8VXpbrdX4R5gQtWvHaqTmNamaoUNBzFS6tc7FtFQRbBKmhQvz7mgnS4W8Ta3J?cluster=devnet',
  },
  {
    label: 'Confidential transfer',
    amount: '0.003 SOL · hidden',
    sig: '3cCf9F…C1ya3B',
    href: 'https://explorer.solana.com/tx/3cCf9FhFzWowdK5NeViK3vSQJw6P2AkfhRVxA6rCNz8p8GKdSYmajofBA1X5wzJwFweKxZt346CF92saC8C1ya3B?cluster=devnet',
  },
  {
    label: 'Withdraw',
    amount: '0.003 SOL · public',
    sig: 'F3kPXd…sZC6r8',
    href: 'https://explorer.solana.com/tx/F3kPXdVPSa9HV4QJtLWGbEmkc3SjpdCw9KtmNdamJFmf5pXuGnJD8tVdfJe38Uekr4FjbyMSNCPdGHTDEsZC6r8?cluster=devnet',
  },
];

export const contexts = [
  { key: 'daily', label: 'Daily', icon: 'briefcase' as const, built: true, text: 'Everyday payments, confidential. Deposit, transfer, withdraw — live in this demo on devnet.' },
  { key: 'api', label: 'API', icon: 'code' as const, built: false, text: 'Lives in the Midnight baseline. No Solana adapter in this demo.' },
  { key: 'defi', label: 'DeFi', icon: 'cube' as const, built: false, text: 'Lives in the Midnight baseline. No Solana adapter in this demo.' },
] as const;
