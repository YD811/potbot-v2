import { absoluteUrl } from '@/lib/hosts'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { HowItWorks, PotDetail } from '@/components/garden/SolanaGarden'
import { POTS, type Season } from '@/lib/garden/config'
import { POT_INDEX_ASSETS, POT_INDEX_SETTINGS } from '@/lib/pot-index/registry'
import { COINGECKO_IDS, MINT_PRICED } from '@/lib/pot-index/coingecko-oracle.server'
import { makePotfolioHref } from '@/lib/garden/potfolio-link'
import { speciesForSector } from '@/lib/garden/garden-art'
import { getGarden } from '@/lib/garden/garden.server'
import type { GardenPot } from '@/lib/garden/types'
import { utc } from '@/components/long-tail/format'
import { BuyPanel } from '@/components/garden/BuyPanel'
import { GARDEN_POT_DISCLAIMER } from '@/lib/garden/devnet-pots'

export const revalidate = 900

type Props = { params: Promise<{ id: string }> }

export function generateStaticParams() {
  return POTS.map(p => ({ id: p.id }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const def = POTS.find(p => p.id === id)
  if (!def) return { title: 'Solana Garden' }
  return {
    title: `${def.name} Pot · Solana Garden`,
    description: `How the ${def.name} narrative on Solana is doing this week, drawn as a plant. Built on CoinGecko data.`,
    alternates: { canonical: absoluteUrl(`/portfolios/garden/${id}`) },
  }
}

/** CoinGecko coin id → symbol, for assets that are registered on this network. */
function registeredByCoinId(): Map<string, string> {
  const registered = new Set(POT_INDEX_ASSETS.map(a => a.symbol))
  const out = new Map<string, string>()
  for (const [symbol, id] of Object.entries(COINGECKO_IDS)) if (registered.has(symbol)) out.set(id, symbol)
  for (const a of MINT_PRICED) if (registered.has(a.symbol) && !out.has(a.coingeckoId)) out.set(a.coingeckoId, a.symbol)
  return out
}

export default async function PotPage({ params }: Props) {
  const { id } = await params
  if (!POTS.some(p => p.id === id)) notFound()
  let pot: GardenPot | undefined
  let observedAt: string | null = null
  let mode: string | null = null
  let climate: { season: Season | null; vsSolana: 'ahead' | 'with' | 'behind' | null; trend30d?: number | null } | null = null
  let solana7d: number | null = null
  try {
    const garden = await getGarden()
    pot = garden.pots.find(p => p.id === id)
    observedAt = garden.observedAt
    mode = garden.mode
    climate = garden.climate?.sectors[id] ?? null
    solana7d = garden.climate?.solana.momentum7d ?? null
  } catch {
    pot = undefined
  }
  const potMint = POT_INDEX_SETTINGS.gardenPots[id] ?? null
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Link href="/portfolios/garden" className="text-sm text-pot-accent underline">← The whole garden</Link>
      {observedAt ? (
        <p className="mt-3 text-sm text-pot-muted">
          {mode === 'live' ? 'Live CoinGecko data' : 'Recorded CoinGecko snapshot'}, updated {utc(observedAt)}
        </p>
      ) : null}
      <div className={potMint ? 'grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]' : ''}>
        <div className="min-w-0">
          {pot && pot.status === 'ok' ? (
            <PotDetail pot={pot} climate={climate} solana7d={solana7d} makeHref={makePotfolioHref(pot, registeredByCoinId())} potfolioHref={potMint ? '#buy' : null} />
          ) : (
            <p className="mt-6 rounded-2xl border border-pot-border bg-pot-card p-4 text-sm text-pot-ink">
              {pot ? pot.reason : 'This Pot is unavailable right now. Try again in a minute.'}
            </p>
          )}
        </div>
        {potMint ? <div className="xl:mt-6"><BuyPanel mint={potMint} note={GARDEN_POT_DISCLAIMER} /></div> : null}
      </div>
      <HowItWorks seasons={!!climate} species={speciesForSector(id)} stage={pot?.status === 'ok' ? pot.stage : 4} />
    </div>
  )
}
