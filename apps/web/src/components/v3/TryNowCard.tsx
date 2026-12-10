import Link from 'next/link'
import { SHOW_AUTOPILOT, SHOW_POCKET_GARDEN } from '@/lib/features'
import { POT_INDEX_SETTINGS } from '@/lib/pot-index/registry'

/**
 * Home hero card: what you can try right now, all on Solana devnet with CoinGecko data. Replaced
 * the BAG card here, which sold a mainnet three-token product next to a "One token" headline.
 */
export function TryNowCard() {
  const rows = [
    { href: '/portfolios/garden', title: 'Solana Garden', body: 'Every Solana narrative as a plant. Size is market cap, condition is the last 7 to 14 days.' },
    ...(SHOW_AUTOPILOT ? [{ href: '/autopilot', title: 'Pot Autopilot', body: 'Write a rule in plain words. An agent buys your POTfolio on schedule and logs why.' }] : []),
    ...(SHOW_POCKET_GARDEN ? [{ href: '/grow', title: 'Pocket Garden', body: 'Plant a basket, water it with small buys, watch it grow with the days you show up.' }] : []),
  ]
  const flagship = POT_INDEX_SETTINGS.flagship
  return (
    <div className="v3-rise rounded-[28px] border border-pot-border bg-pot-card p-6 sm:p-8" style={{ animationDelay: '260ms' }}>
      <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-pot-accent">
        <span className="v3-live-dot h-2 w-2 rounded-full bg-pot-green" />Try it now · Solana devnet
      </p>
      <h2 className="mt-2 font-display text-3xl font-semibold leading-tight text-white">One token, three ways in</h2>
      <ul className="mt-5 divide-y divide-pot-border">
        {rows.map((r) => (
          <li key={r.href}>
            <Link href={r.href} className="group flex items-start justify-between gap-4 py-3">
              <span>
                <span className="block font-semibold text-white group-hover:text-pot-accent">{r.title}</span>
                <span className="mt-0.5 block text-sm text-pot-muted">{r.body}</span>
              </span>
              <span aria-hidden className="mt-1 text-pot-muted group-hover:text-pot-accent">→</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Link href={flagship ? `/portfolios/${flagship}` : '/portfolios'} className="btn-primary px-5 py-2.5 text-sm">Buy a POTfolio</Link>
        <span className="text-xs text-pot-muted">Test tokens, prices from CoinGecko.</span>
      </div>
    </div>
  )
}
