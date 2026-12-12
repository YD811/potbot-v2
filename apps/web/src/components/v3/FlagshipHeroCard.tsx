'use client'

import Link from 'next/link'
import { usePot, usePotStats, useNavHistory } from '@/hooks/usePotIndex'
import { POT_INDEX_SETTINGS } from '@/lib/pot-index/registry'
import { CompositionBar } from '@/components/pot-index/CompositionBar'
import { Sparkline } from '@/components/pot-index/NavChart'

/**
 * Home hero card: one real POTfolio, shown as the example of how PotBot works. All-Weather
 * (S&P 500, gold, bitcoin, staked SOL) because it is the clearest "stocks + gold + crypto in one
 * token" case. Falls back to the flagship. Live from chain; devnet test tokens, labelled as such.
 */
const HERO_MINT = POT_INDEX_SETTINGS.hybridPots.allweather ?? POT_INDEX_SETTINGS.flagship

const STEPS = [
  { n: '1', t: 'Deposit USDC', b: 'One signature. The basket is bought for you.' },
  { n: '2', t: 'Hold one token', b: 'It tracks every asset inside, at their weights.' },
  { n: '3', t: 'Cash out any time', b: 'Redeem for the assets or for USDC.' },
]

export function FlagshipHeroCard() {
  const pot = usePot(HERO_MINT)
  const stats = usePotStats(pot.data)
  const history = useNavHistory(HERO_MINT, '7d')
  const series = history.data?.points ?? []
  const p = pot.data
  const price = stats.data?.indexPrice
  return (
    <div className="v3-rise rounded-[28px] border border-pot-border bg-pot-card p-6 sm:p-8" style={{ animationDelay: '260ms' }}>
      <p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-muted">Example POTfolio</p>
      <div className="mt-2 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-2xl sm:truncate sm:text-3xl font-semibold leading-tight text-white">{p?.name ?? 'All-Weather on Solana'}</h2>
          <p className="mt-1 font-mono text-sm text-pot-muted">${p?.symbol ?? 'HALL'} · stocks, gold and crypto</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-xl tabular-nums text-white sm:text-2xl">{price != null ? `$${price.toFixed(4)}` : '—'}</p>
          <p className="text-xs text-pot-muted">per token</p>
        </div>
      </div>
      {series.length >= 2 && <Sparkline points={series} width={360} height={44} fill={false} className="mt-4 h-11 w-full" />}
      <div className="mt-5">{p ? <CompositionBar pot={p} /> : <div className="h-16 animate-pulse rounded-xl bg-pot-border/40" />}</div>
      <ol className="mt-6 grid gap-3 sm:grid-cols-3">
        {STEPS.map((s) => (
          <li key={s.n} className="rounded-2xl border border-pot-border p-3">
            <span className="font-mono text-xs text-pot-accent">{s.n}</span>
            <p className="mt-1 text-sm font-semibold text-white">{s.t}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-pot-muted">{s.b}</p>
          </li>
        ))}
      </ol>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link href={HERO_MINT ? `/portfolios/${HERO_MINT}` : '/portfolios'} className="btn-primary px-5 py-2.5 text-sm">Try it with test USDC</Link>
        <span className="text-xs text-pot-muted">Devnet test tokens. Prices from CoinGecko.</span>
      </div>
    </div>
  )
}
