'use client'

import type { PotView } from '@/lib/pot-index/client'

/**
 * Catalog counters from chain: how many POTfolios and distinct assets are live. Total value and
 * holders are left out while the program runs on devnet with test tokens: test-dollar TVL says
 * nothing about the product and reads as "empty".
 */
export function ProtocolStats({ pots }: { pots: PotView[] }) {
  const assets = new Set(pots.flatMap((p) => p.legs.map((l) => l.mint.toBase58()))).size
  const items = [
    { label: 'POTfolios', value: String(pots.length) },
    { label: 'Assets inside', value: String(assets) },
    { label: 'Prices', value: 'CoinGecko' },
    { label: 'Network', value: 'Solana devnet' },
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
