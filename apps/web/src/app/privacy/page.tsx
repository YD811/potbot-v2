import type { Metadata } from 'next'
import { LegalPage, LegalSection } from '@/components/LegalPage'

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What PotBot collects (very little), why, who processes it, and how to have it deleted.',
  alternates: { canonical: '/privacy' },
}

const UPDATED = 'December 20, 2026'

const PROCESSORS: { name: string; what: string }[] = [
  { name: 'Vercel', what: 'Hosts the site and app; keeps short-lived server logs. Vercel Web Analytics counts page views without cookies.' },
  { name: 'Supabase', what: 'Database for the waitlist, BAG joins, referrals and points, Autopilot rules and run logs.' },
  { name: 'Privy', what: 'Optional sign-in with email, Google, X, LinkedIn or a wallet, and embedded wallets if you choose one.' },
  { name: 'Jupiter', what: 'Quotes and builds swaps. Receives your wallet address and the swap you ask for.' },
  { name: 'CoinGecko', what: 'Market data. Receives no personal data from you.' },
  { name: 'Solana RPC providers', what: 'Read the chain and send the transactions you sign. See your IP address and wallet address.' },
  { name: 'Anthropic', what: 'Only for Autopilot and Copilot: the text of the rule or question you type is sent to turn it into a strict rule or an explanation.' },
]

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy"
      updated={UPDATED}
      lede="We collect as little as we can. No account is needed to look around, we never see your private keys, and we do not sell data."
    >
      <LegalSection n={1} title="Who is responsible">
        <p>
          PotBot is built by a small team based in Amsterdam, the Netherlands. For anything about your data, write to{' '}
          <a href="mailto:hello@potbot.fun" className="text-white underline underline-offset-4">hello@potbot.fun</a>.
        </p>
      </LegalSection>

      <LegalSection n={2} title="What we collect">
        <ul>
          <li><strong>Wallet address.</strong> When you connect a wallet, the app uses its public address to show balances and build transactions. If you join a BAG, use a referral link, earn points or set up Autopilot, we store the address with that record.</li>
          <li><strong>Email.</strong> Only if you join the waitlist or sign in with email. Used to tell you about launches and access. Write to us and we stop.</li>
          <li><strong>Sign-in details.</strong> If you sign in through Privy with Google, X or LinkedIn, Privy shares the basic profile needed for the login.</li>
          <li><strong>What you type into AI features.</strong> Autopilot rules and Copilot questions, with the resulting rule and each run, so the public agent log can show what the agent did.</li>
          <li><strong>Technical data.</strong> IP address and browser details in server logs and for rate limits on forms. Kept short term.</li>
          <li><strong>Settings in your browser.</strong> Theme, dismissed banners, a referral code and similar preferences are kept in your own browser&apos;s local storage, not on our servers.</li>
        </ul>
        <p>
          Transactions you sign are public on the Solana blockchain by design. Anyone can read them, and nobody, including us, can delete them.
        </p>
      </LegalSection>

      <LegalSection n={3} title="What we do not collect">
        <ul>
          <li>Private keys or seed phrases. Never. No one from PotBot will ever ask for them.</li>
          <li>Advertising or cross-site tracking cookies.</li>
          <li>We do not sell or rent personal data.</li>
        </ul>
      </LegalSection>

      <LegalSection n={4} title="Why we use it">
        <ul>
          <li>To run the features you ask for: quotes, swaps, deposits, exits, referrals, points, Autopilot.</li>
          <li>To keep the service safe: rate limits, abuse and fraud prevention, debugging.</li>
          <li>To tell you about launches if you joined the waitlist.</li>
          <li>To understand which pages are used, in aggregate, without cookies.</li>
        </ul>
      </LegalSection>

      <LegalSection n={5} title="Who processes it for us">
        <div className="overflow-hidden rounded-3xl border border-pot-border bg-pot-card">
          <dl className="divide-y divide-pot-border">
            {PROCESSORS.map((p) => (
              <div key={p.name} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[180px_1fr] sm:gap-4">
                <dt className="font-semibold text-white">{p.name}</dt>
                <dd className="text-[15px]">{p.what}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p>Your wallet app (Phantom, Solflare, Backpack and others) has its own privacy policy, which applies to what it does.</p>
      </LegalSection>

      <LegalSection n={6} title="How long we keep it">
        <p>
          Waitlist emails until you unsubscribe or ask us to delete them. BAG, referral, points and Autopilot records while the feature runs, so that
          points and logs stay correct. Server logs for a short period set by our host. On-chain data stays on the blockchain permanently.
        </p>
      </LegalSection>

      <LegalSection n={7} title="Your choices and rights">
        <p>
          You can ask us for a copy of the data we hold about you, to correct it, or to delete it, by writing to hello@potbot.fun from the email
          involved or by signing a message with the wallet involved. Depending on where you live, you may have further rights, including complaining to
          your data protection authority. We cannot change or delete anything recorded on the blockchain.
        </p>
      </LegalSection>

      <LegalSection n={8} title="Children">
        <p>PotBot is not meant for anyone under 18. We do not knowingly collect data from children.</p>
      </LegalSection>

      <LegalSection n={9} title="Changes">
        <p>When we add a feature that uses data in a new way, we update this page and the date at the top before it goes live.</p>
      </LegalSection>
    </LegalPage>
  )
}
