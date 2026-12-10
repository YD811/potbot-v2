'use client'

import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { SEASON_COPY, SEASON_NAME } from '@/lib/garden/config'
import type { GardenClimate } from '@/lib/garden/types'
import { SeasonChip, seasonTint } from './Climate'

const signed = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

/** One line of market weather from the Solana Garden, linking to the full climate. */
export function WeatherStrip() {
  const q = useQuery({
    queryKey: ['garden', 'summary'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const r = await fetch('/api/garden?summary=1')
      const j = (await r.json()) as { climate?: GardenClimate | null }
      return j.climate ?? null
    },
  })
  const c = q.data
  if (!c) return null
  const s = c.solana
  return (
    <Link
      href="/portfolios/garden#climate"
      className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-pot-border bg-pot-card px-4 py-3 transition hover:border-pot-accent/60"
      style={seasonTint(s.season)}
    >
      <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-pot-muted">Market weather</span>
      <span className="flex items-center gap-2 font-semibold text-white">Solana: <SeasonChip season={s.season} /></span>
      <span className="hidden text-sm text-pot-muted md:inline">{SEASON_COPY[s.season]}.</span>
      <span className="text-sm tabular-nums text-white">30d {signed(s.trend30d)} · 7d {signed(s.momentum7d)}</span>
      {c.market.fearGreed && <span className="text-sm tabular-nums text-white">Fear &amp; Greed {Math.round(c.market.fearGreed.value)}</span>}
      <span className="ml-auto text-sm text-pot-accent">See sectors in the Garden →</span>
      <span className="sr-only">{SEASON_NAME[s.season]}</span>
    </Link>
  )
}
