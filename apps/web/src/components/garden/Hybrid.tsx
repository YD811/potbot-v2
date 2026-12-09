'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ATTRIBUTION, HYBRID_DISCLAIMER, HYBRID_RULES, XSTOCK_FLOAT_NOTE, XSTOCK_TOOLTIP } from '@/lib/garden/config'
import { HYBRID_SPECIES } from '@/lib/garden/garden-art'
import { HYBRID_POT_DEVNET_NOTE } from '@/lib/garden/hybrid-devnet'
import { usMarketState } from '@/lib/garden/market-hours'
import type { HybridLeg, HybridPot } from '@/lib/garden/types'
import { usdCompact } from '@/components/long-tail/format'
import { Plant } from './Plant'
import { Badge } from './SolanaGarden'

const signed = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)
const STOCK = '#C98F12'
const TOKEN = '#5B7CFA'

/** Shown only while the US stock exchange is closed. Decided in the browser, so the page can be cached. */
export function MarketClosedBadge() {
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    const tick = () => setClosed(!usMarketState(new Date()).open)
    tick()
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [])
  if (!closed) return null
  return <span className="rounded-full border border-pot-border px-2 py-0.5 text-sm text-pot-muted" title="The US stock exchange is closed now. Tokenized stocks still trade onchain.">US market closed</span>
}

/** Stocks against tokens over 7 days: two bars on one scale, zero in the middle. */
export function SleeveBars({ stock, crypto }: { stock: number | null; crypto: number | null }) {
  const scale = Math.max(Math.abs(stock ?? 0), Math.abs(crypto ?? 0), 0.05)
  const row = (label: string, v: number | null, color: string) => (
    <div className="grid grid-cols-[3.5rem_1fr_3.5rem] items-center gap-2 text-sm">
      <span className="text-pot-muted">{label}</span>
      <span className="relative h-2.5 rounded-full bg-pot-border/60" role="img" aria-label={`${label} ${signed(v)} in 7 days`}>
        <span className="absolute inset-y-0 left-1/2 w-px bg-pot-muted/50" />
        {v !== null ? (
          <span className="absolute inset-y-0 rounded-full" style={{ backgroundColor: color, width: `${(Math.abs(v) / scale) * 50}%`, ...(v >= 0 ? { left: '50%' } : { right: '50%' }) }} />
        ) : null}
      </span>
      <span className="text-right font-semibold tabular-nums text-pot-ink">{signed(v)}</span>
    </div>
  )
  return <div className="space-y-1.5">{row('Stocks', stock, STOCK)}{row('Tokens', crypto, TOKEN)}</div>
}

export function GapChip({ gap }: { gap: number | null }) {
  if (gap === null) return null
  const pts = `${gap >= 0 ? '+' : ''}${(gap * 100).toFixed(1)} pts`
  const who = Math.abs(gap) < 0.005 ? 'level' : gap > 0 ? 'stocks ahead' : 'tokens ahead'
  return <span className="rounded-full border border-pot-border px-2 py-0.5 text-sm text-pot-ink" title="Stocks minus tokens over 7 days">Narrative gap {pts} · {who}</span>
}

function HybridCard({ pot, index }: { pot: HybridPot; index: number }) {
  const nodata = pot.status === 'nodata'
  return (
    <Link href={`/portfolios/garden/hybrid/${pot.id}`} className="garden-card flex h-full flex-col overflow-hidden rounded-3xl border border-pot-border bg-pot-card hover:border-pot-accent/60 focus-visible:border-pot-accent focus-visible:outline-none">
      <div className="h-1.5 w-full" style={{ backgroundColor: pot.color }} aria-hidden />
      <div className="flex flex-1 items-end gap-4 pr-5">
        <div className="flex w-[28%] max-w-[120px] shrink-0 items-end self-stretch px-2 pt-4">
          <Plant stage={pot.stage} condition={nodata ? 'nodata' : pot.condition} species={HYBRID_SPECIES[pot.id] ?? null} alt={nodata ? `${pot.name}: not enough data` : `${pot.name}: ${pot.stageName}`} size="fill" sway swayDelay={-index * 1.3} />
        </div>
        <div className="min-w-0 flex-1 py-4">
          <p className="font-display text-lg font-semibold tracking-[-0.01em] text-pot-ink">{pot.name}</p>
          {nodata ? (
            <p className="mt-2 text-sm text-pot-muted">{pot.reason}</p>
          ) : (
            <>
              <p className="mt-1 font-mono text-sm text-pot-muted">{pot.legs.map(l => l.symbol).join(' · ')}</p>
              <div className="mt-4"><SleeveBars stock={pot.sleeveChange7d.stock} crypto={pot.sleeveChange7d.crypto} /></div>
              <div className="mt-3 flex flex-wrap gap-1.5"><GapChip gap={pot.narrativeGap} /></div>
            </>
          )}
        </div>
      </div>
    </Link>
  )
}

/** The Hybrid row of the garden: one plant per theme, stocks against tokens. */
export function HybridRow({ pots }: { pots: HybridPot[] }) {
  if (!pots.length) return null
  return (
    <section id="hybrid" className="mt-10 scroll-mt-24" aria-labelledby="hybrid-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="hybrid-title" className="text-xl font-semibold text-pot-ink">Hybrid: stocks next to tokens</h2>
        <MarketClosedBadge />
      </div>
      <p className="mt-1 max-w-3xl text-sm text-pot-muted">
        One theme, two halves: tokenized stocks and crypto tokens that trade on Solana. The bars show what each half did in 7 days.
      </p>
      <div className="mt-4 grid grid-cols-1 items-stretch gap-3 md:grid-cols-2">
        {pots.map((p, i) => <HybridCard key={p.id} pot={p} index={i} />)}
      </div>
      <p className="mt-3 text-sm text-pot-muted">{XSTOCK_FLOAT_NOTE}. {ATTRIBUTION}. {HYBRID_DISCLAIMER}</p>
    </section>
  )
}

function Lines({ stock, crypto }: { stock: number[]; crypto: number[] }) {
  if (stock.length < 2 || crypto.length < 2) return null
  const all = [...stock, ...crypto]
  const min = Math.min(...all)
  const span = Math.max(...all) - min || 1
  const pts = (s: number[]) => s.map((v, i) => `${(i / (s.length - 1)) * 100},${38 - ((v - min) / span) * 36}`).join(' ')
  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-pot-muted">
        <span>Last {stock.length - 1} days, both halves from 100</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ backgroundColor: STOCK }} />Stocks {stock[stock.length - 1].toFixed(0)}</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ backgroundColor: TOKEN }} />Tokens {crypto[crypto.length - 1].toFixed(0)}</span>
      </div>
      <svg viewBox="0 0 100 40" className="mt-2 h-24 w-full" preserveAspectRatio="none" role="img" aria-label={`Stocks ended at ${stock[stock.length - 1].toFixed(0)} and tokens at ${crypto[crypto.length - 1].toFixed(0)}, both from 100`}>
        <polyline points={pts(stock)} fill="none" stroke={STOCK} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <polyline points={pts(crypto)} fill="none" stroke={TOKEN} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}

function LegRow({ leg }: { leg: HybridLeg }) {
  return (
    <tr className="border-t border-pot-border">
      <td className="py-2 pr-3">
        <span className="flex flex-wrap items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {leg.image ? <img src={leg.image} alt="" className="h-5 w-5 rounded-full" loading="lazy" /> : null}
          <span className="font-semibold text-pot-ink">{leg.symbol}</span>
          <span className="text-pot-muted">{leg.name}</span>
          {leg.isStock ? (
            <span tabIndex={0} className="group relative cursor-help rounded-full border px-2 py-0.5 text-sm text-pot-ink focus-visible:outline-none" style={{ borderColor: STOCK }}>
              Stock{leg.issuer ? ` · ${leg.issuer}` : ''}
              <span role="tooltip" className="pointer-events-none absolute left-0 top-full z-10 mt-1 hidden w-60 rounded-xl border border-pot-border bg-pot-card p-2 text-sm font-normal text-pot-ink shadow-lg group-hover:block group-focus:block">{XSTOCK_TOOLTIP}</span>
            </span>
          ) : null}
        </span>
      </td>
      <td className="py-2 pr-3 text-right tabular-nums text-pot-ink">{(leg.weightBps / 100).toFixed(0)}%</td>
      <td className="py-2 pr-3 text-right tabular-nums text-pot-ink">{signed(leg.change7d)}</td>
      <td className="py-2 pr-3 text-right tabular-nums text-pot-muted">{usdCompact(leg.reserveUsd)}</td>
      <td className="py-2 pr-3 text-right tabular-nums text-pot-muted">{usdCompact(leg.volume24hSolanaUsd)}</td>
      <td className="py-2 text-right tabular-nums text-pot-muted">{usdCompact(leg.marketCapUsd)}</td>
    </tr>
  )
}

export function HybridDetail({ pot, devnetHref = null }: { pot: HybridPot; devnetHref?: string | null }) {
  return (
    <section className="mt-6 rounded-2xl border border-pot-border bg-pot-card p-5">
      <div className="flex flex-col gap-6 md:flex-row">
        <div className="flex items-end justify-center md:w-[320px] md:shrink-0">
          <Plant stage={pot.stage} condition={pot.condition} species={HYBRID_SPECIES[pot.id] ?? null} alt={`${pot.name}: ${pot.stageName}`} size="xl" priority sway className="max-md:!w-44" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 font-display text-3xl font-semibold tracking-[-0.02em] text-pot-ink">
            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: pot.color }} aria-hidden />
            {pot.name}
            <span className="rounded-full border border-pot-border px-2 py-0.5 text-sm font-normal text-pot-muted">Hybrid</span>
            <MarketClosedBadge />
          </h1>
          <div className="mt-4 max-w-md"><SleeveBars stock={pot.sleeveChange7d.stock} crypto={pot.sleeveChange7d.crypto} /></div>
          <div className="mt-3 flex flex-wrap items-center gap-2"><GapChip gap={pot.narrativeGap} /><Badge condition={pot.condition} /></div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-pot-muted">Whole Pot, 7 days</dt><dd className="font-mono text-2xl font-medium tabular-nums text-pot-ink">{signed(pot.change7d)}</dd></div>
            <div><dt className="text-pot-muted">14 days</dt><dd className="font-mono text-2xl font-medium tabular-nums text-pot-ink">{signed(pot.change14d)}</dd></div>
            <div><dt className="text-pot-muted">Liquidity on Solana</dt><dd className="font-mono text-2xl font-medium tabular-nums text-pot-ink">{usdCompact(pot.reserveUsd)}</dd></div>
            <div><dt className="text-pot-muted">Stage</dt><dd className="font-mono text-2xl font-medium tabular-nums text-pot-ink">{pot.stage}<span className="text-pot-muted">/6</span></dd></div>
          </dl>
          <Lines stock={pot.history.stock} crypto={pot.history.crypto} />
          {devnetHref ? (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link href={devnetHref} className="btn-primary inline-flex min-h-[44px] items-center px-5 text-sm">Hold as one token</Link>
              <span className="text-sm text-pot-muted">{HYBRID_POT_DEVNET_NOTE}</span>
            </div>
          ) : null}
        </div>
      </div>
      <div className="mt-6 overflow-x-auto border-t border-pot-border pt-5">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-sm text-pot-muted">
              <th className="pb-2 pr-3 text-left font-normal">Leg</th><th className="pb-2 pr-3 text-right font-normal">Weight</th><th className="pb-2 pr-3 text-right font-normal">7d</th>
              <th className="pb-2 pr-3 text-right font-normal">Solana liquidity</th><th className="pb-2 pr-3 text-right font-normal">Solana 24h volume</th><th className="pb-2 text-right font-normal">Market cap</th>
            </tr>
          </thead>
          <tbody>{pot.legs.map(l => <LegRow key={l.id} leg={l} />)}</tbody>
        </table>
      </div>
      <p className="mt-4 text-sm text-pot-muted">{XSTOCK_FLOAT_NOTE}.</p>
      <details className="group mt-2 border-t border-pot-border pt-2">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-base font-semibold text-pot-ink">How this Pot works<span className="text-pot-muted transition group-open:rotate-45" aria-hidden>+</span></summary>
      <ul className="mt-2 list-disc space-y-2 pb-2 pl-5 text-sm text-pot-muted">
        <li>{pot.blurb}</li>
        <li>{pot.reason}</li>
        <li>For a tokenized stock, the market cap is the value of the tokens that exist onchain, not of the company.</li>
        <li>A leg needs at least {usdCompact(HYBRID_RULES.minReserveUsd)} of liquidity and {usdCompact(HYBRID_RULES.minSolanaVolumeUsd)} of 24h volume on Solana. The most liquid ones are taken, equal weight inside each half, no leg above {HYBRID_RULES.legCap * 100}%.</li>
        <li>Narrative gap is the 7-day change of the stocks minus that of the tokens, in points.</li>
      </ul>
      </details>
      <p className="mt-4 text-sm text-pot-muted">{ATTRIBUTION}. {HYBRID_DISCLAIMER}</p>
    </section>
  )
}
