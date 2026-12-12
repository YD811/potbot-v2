'use client'

import { STAGES, plantSrc, type PlantSeries } from '@/lib/pot-index/garden'
import { RULES } from '@/lib/garden/config'
import { ConditionChip } from './PotWeather'

/**
 * One legend for every POTfolio on the site: size = value held inside (six levels), weather =
 * how the assets inside moved. The same plant and the same words on cards, pot pages and the
 * Dashboard, so nobody has to learn two scales.
 */
export function PotSizeGuide({ series = 'purple', compact = false }: { series?: PlantSeries; compact?: boolean }) {
  return (
    <section aria-labelledby="pot-size-guide" className="rounded-3xl border border-pot-border bg-pot-card p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="pot-size-guide" className="font-display text-xl font-semibold tracking-[-0.02em] text-white sm:text-2xl">How to read a POTfolio</h2>
        <span className="text-sm text-pot-muted">Same on every card, page and in your Dashboard</span>
      </div>
      <p className="mt-1 text-sm text-pot-muted">
        <span className="text-white">Size</span> is the value held inside the POTfolio. <span className="text-white">Weather</span> is how the assets inside moved, from CoinGecko prices.
      </p>
      <ol className={`mt-5 grid grid-cols-3 gap-3 ${compact ? 'sm:grid-cols-6' : 'sm:grid-cols-6'}`}>
        {STAGES.map((s) => (
          <li key={s.level} className="flex flex-col items-center rounded-2xl border border-pot-border bg-pot-dark/40 px-2 pb-3 pt-2 text-center">
            <div className="flex h-20 w-full items-end justify-center">
              {/* Plants grow with the level: the picture itself is the scale. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={plantSrc(series, s.level)} alt="" className="object-contain" style={{ maxHeight: `${40 + s.level * 8}px` }} />
            </div>
            <span className="mt-2 text-sm font-semibold text-white">{s.name}</span>
            <span className="font-mono text-xs tabular-nums text-pot-muted">from {s.label}</span>
          </li>
        ))}
      </ol>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-pot-muted">
        <span className="flex items-center gap-1.5"><ConditionChip condition="rising" /> {Math.round(RULES.risingAt7d * 100)}% or more in 7 days</span>
        <span className="flex items-center gap-1.5"><ConditionChip condition="healthy" /> normal moves</span>
        <span className="flex items-center gap-1.5"><ConditionChip condition="frozen" /> under {Math.round(RULES.frozenBand14d * 100)}% in a month</span>
        <span className="flex items-center gap-1.5"><ConditionChip condition="wilting" /> {Math.round(RULES.wiltingAt7d * 100)}% or worse in 7 days</span>
      </div>
    </section>
  )
}
