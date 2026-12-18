import { absoluteUrl } from '@/lib/hosts'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { HybridDetail } from '@/components/garden/Hybrid'
import { HYBRID_POTS } from '@/lib/garden/config'
import { getGarden } from '@/lib/garden/garden.server'
import { POT_INDEX_SETTINGS } from '@/lib/pot-index/registry'
import type { HybridPot } from '@/lib/garden/types'
import { utc } from '@/components/long-tail/format'
import { BuyPanel } from '@/components/garden/BuyPanel'
import { HYBRID_DEVNET_POTS, HYBRID_POT_DEVNET_NOTE } from '@/lib/garden/hybrid-devnet'

export const revalidate = 900

type Props = { params: Promise<{ id: string }> }

export function generateStaticParams() {
  return HYBRID_POTS.map(p => ({ id: p.id }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const def = HYBRID_POTS.find(p => p.id === id)
  if (!def) return { title: 'Solana Garden' }
  return {
    title: `${def.name} · Hybrid Pot · Solana Garden`,
    description: `${def.blurb} Stocks against tokens over the last week, from CoinGecko data.`,
    alternates: { canonical: absoluteUrl(`/portfolios/garden/hybrid/${id}`) },
  }
}

export default async function HybridPotPage({ params }: Props) {
  const { id } = await params
  if (!HYBRID_POTS.some(p => p.id === id)) notFound()
  let pot: HybridPot | undefined
  let observedAt: string | null = null
  let mode: string | null = null
  try {
    const garden = await getGarden()
    pot = garden.hybrid?.find(p => p.id === id)
    observedAt = garden.observedAt
    mode = garden.mode
  } catch {
    pot = undefined
  }
  const devnet = POT_INDEX_SETTINGS.hybridPots[id]
  // The bed re-picks its token side from CoinGecko; the devnet token holds a fixed set. Say so when they differ.
  const fixed = HYBRID_DEVNET_POTS.find(p => p.hybridId === id)
  const bedSymbols = (pot?.legs ?? []).map(l => l.symbol.toUpperCase()).sort().join(',')
  const tokenSymbols = (fixed?.legs ?? []).map(([s]) => s.toUpperCase()).sort().join(',')
  const note = fixed && bedSymbols && bedSymbols !== tokenSymbols
    ? `${HYBRID_POT_DEVNET_NOTE} This bed picks its token side from CoinGecko every day; the $${fixed.symbol} token holds a fixed set: ${fixed.legs.map(([s]) => s.replace(/X$/, 'x')).join(', ')}.`
    : HYBRID_POT_DEVNET_NOTE
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Link href="/portfolios/garden" className="text-sm text-pot-accent underline">← The whole garden</Link>
      {observedAt ? <p className="mt-3 text-xs text-pot-muted">{mode === 'live' ? 'Live CoinGecko data' : 'Recorded CoinGecko snapshot'}, updated {utc(observedAt)}</p> : null}
      <div className={devnet ? 'grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]' : ''}>
        <div className="min-w-0">
          {pot && pot.status === 'ok' ? (
            <HybridDetail pot={pot} devnetHref={devnet ? '#buy' : null} />
          ) : (
            <p className="mt-6 rounded-2xl border border-pot-border bg-pot-card p-4 text-sm text-pot-ink">{pot ? pot.reason : 'This Pot is unavailable right now. Try again in a minute.'}</p>
          )}
        </div>
        {devnet ? <div className="xl:mt-6"><BuyPanel mint={devnet} note={note} /></div> : null}
      </div>
    </div>
  )
}
