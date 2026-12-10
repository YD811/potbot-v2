'use client'

import { useQuery } from '@tanstack/react-query'
import type { Condition } from '@/lib/garden/config'
import { SEASON_COPY } from '@/lib/garden/config'
import { SeasonChip } from '@/components/garden/Climate'
import { CONDITION_LABEL, type PotWeather } from '@/lib/pot-index/weather'

/** Weather for every live POTfolio, one request, shared by every card on the page. */
export function usePotWeather() {
  return useQuery({
    queryKey: ['pot-index', 'weather'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const r = await fetch('/api/pot-index/weather')
      const j = (await r.json()) as { weather?: Record<string, PotWeather> }
      return j.weather ?? {}
    },
  })
}

const CONDITION_STYLE: Record<Condition, { ink: string; bg: string; dot: string }> = {
  rising: { ink: 'text-pot-green', bg: 'rgba(92,170,98,0.12)', dot: '#3F9750' },
  healthy: { ink: 'text-pot-ink', bg: 'rgba(92,170,98,0.06)', dot: '#6FA86F' },
  frozen: { ink: 'text-pot-ink', bg: 'rgba(110,146,186,0.12)', dot: '#5C86B4' },
  wilting: { ink: 'text-pot-accent', bg: 'rgba(214,120,48,0.12)', dot: '#C2622A' },
}

export function ConditionChip({ condition, title }: { condition: Condition; title?: string }) {
  const s = CONDITION_STYLE[condition]
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 rounded-full border border-pot-border px-2 py-0.5 text-sm ${s.ink}`} style={{ backgroundColor: s.bg }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.dot }} />
      {CONDITION_LABEL[condition]}
    </span>
  )
}

const signed = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

/** Compact: plant mood + season chips. `detail` adds the one-line reason underneath. */
export function PotWeatherBadge({ mint, detail = false, className = '' }: { mint: string; detail?: boolean; className?: string }) {
  const q = usePotWeather()
  const w = q.data?.[mint]
  if (!w) return null
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-1.5">
        <ConditionChip condition={w.condition} title={w.reason} />
        <SeasonChip season={w.season} />
        {detail && <span className="text-sm tabular-nums text-pot-muted">7d {signed(w.change7d)}{w.change30d !== null ? ` · 30d ${signed(w.change30d)}` : ''}</span>}
      </div>
      {detail && (
        <p className="mt-1.5 text-sm text-pot-muted">
          {w.reason} Season: {SEASON_COPY[w.season].toLowerCase()}. From CoinGecko prices of the assets inside. Past prices, not a forecast.
        </p>
      )}
    </div>
  )
}
