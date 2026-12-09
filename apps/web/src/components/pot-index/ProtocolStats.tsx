'use client'

import { useAllPotStats } from '@/hooks/usePotIndex'
import type { PotView } from '@/lib/pot-index/client'

/**
 * Protocol-wide counters from chain: Pots, total value, holders. Reads the same cached queries as
 * the list below it (one batched balance call for all Pots), so it adds no RPC load of its own.
 * Holders = index-token accounts with a balance, summed over Pots.
 */
export function ProtocolStats({ pots }: { pots: PotView[] }) {
  const stats = useAllPotStats(pots)
  const rows = stats.data ? Object.values(stats.data) : null
  const fmt = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
  const items = [
    { label: 'POTfolios', value: String(pots.length) },
    { label: 'Total value', value: rows ? fmt(rows.reduce((a, r) => a + r.navUsd, 0)) : '—' },
    { label: 'Holders', value: rows ? String(rows.reduce((a, r) => a + r.holders, 0)) : '—' },
  ]
  return (
    <div className="mb-6 flex flex-wrap items-baseline gap-x-8 gap-y-2 border-b border-pot-border pb-4">
      {items.map((it) => (
        <div key={it.label} className="flex items-baseline gap-2">
          <span className="font-mono text-base tabular-nums text-white">{it.value}</span>
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-pot-muted">{it.label}</span>
        </div>
      ))}
    </div>
  )
}
