'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { usePots, useAssetPrices, useAllPotStats } from '@/hooks/usePotIndex'
import { PotCard } from '@/components/pot-index/PotCard'
import { PotCardSkeletonGrid } from '@/components/pot-index/PotCardSkeleton'
import { ProtocolStats } from '@/components/pot-index/ProtocolStats'
import { MyPositions } from '@/components/pot-index/MyPositions'
import { potAssetType, isPersonalPot, matchesAssetFilter } from '@/lib/pot-index/garden'
import { isCuratedPot } from '@/lib/pot-index/registry'
import type { PotView } from '@/lib/pot-index/client'
import { PageHeader } from '@/components/PageHeader'
import { PortfolioTabs } from '@/components/pot-index/PortfolioTabs'
import { WeatherStrip } from '@/components/garden/WeatherStrip'
import { PotSizeGuide } from '@/components/pot-index/PotSizeGuide'
import { BagCard, useBagRecipes } from '@/components/bag/BagCard'

// One filter: what the basket holds. The views (All, Garden, BAG) are the tabs above.
// Every Pot with a stock also holds tokens, so the useful split is: tokens only, or with stocks.
const TYPES = [
  { id: 'all', label: 'All' },
  { id: 'crypto', label: 'Crypto only' },
  { id: 'stock', label: 'With stocks' },
] as const

const SORTS = [
  { id: 'tvl', label: 'Value' },
  { id: 'holders', label: 'Holders' },
  { id: 'perf', label: 'Performance' },
  { id: 'newest', label: 'Newest' },
] as const

const CHIP = 'rounded-full border px-3.5 py-1.5 text-sm transition duration-200 ease-pot'
const SEG = 'rounded-full px-3 py-1 text-sm transition duration-200 ease-pot'
const CHIP_IDLE = 'border-pot-border text-pot-muted hover:border-pot-muted/60 hover:text-white'
const CHIP_ACTIVE = 'bg-pot-accent text-pot-dark border-pot-accent'

export default function PortfoliosPage() {
  const pots = usePots()
  const prices = useAssetPrices()
  const [type, setType] = useState<string>('all')
  const [sort, setSort] = useState<'tvl' | 'holders' | 'newest' | 'perf'>('tvl')
  // PotBot's own POTfolios by default; anyone else's (and test Pots) one click away.
  const [community, setCommunity] = useState(false)
  const publicPots = useMemo(() => (pots.data ?? []).filter((p) => !isPersonalPot(p)), [pots.data])
  const communityCount = publicPots.filter((p) => !isCuratedPot(p)).length
  const stats = useAllPotStats(pots.data)
  const bags = useBagRecipes()
  // A BAG holds bitcoin, a tokenized stock and gold: a mixed basket, so it is listed under Stocks too.
  const bagRows = matchesAssetFilter('mixed', type) ? bags.data?.rows ?? [] : []
  const shown = useMemo(() => {
    // Personal Pots (Pocket Garden) stay out of the public list; they open by address.
    const list = publicPots.filter((p) => isCuratedPot(p) !== community && matchesAssetFilter(potAssetType(p), type))
    const st = stats.data ?? {}
    const g = (p: PotView) => st[p.address.toBase58()]
    // Stable order: coarse buckets so cent-level price moves do not swap rows, then creation time, then address.
    const tie = (a: PotView, b: PotView) => b.createdAt - a.createdAt || a.address.toBase58().localeCompare(b.address.toBase58())
    return [...list].sort((a, b) => {
      if (sort === 'newest') return tie(a, b)
      if (sort === 'holders') return (g(b)?.holders ?? 0) - (g(a)?.holders ?? 0) || tie(a, b)
      if (sort === 'perf') return Math.round(((g(b)?.perf ?? -1) - (g(a)?.perf ?? -1)) * 1000) || tie(a, b)
      return Math.round((g(b)?.navUsd ?? 0) - (g(a)?.navUsd ?? 0)) || tie(a, b)
    })
  }, [publicPots, community, type, sort, stats.data])

  useEffect(() => {
    document.title = 'POTfolios · PotBot'
  }, [])

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <PortfolioTabs active="all" />
      <WeatherStrip />
      <PageHeader
        title="POTfolios"
        lede={<>A basket of assets as one token. POTfolios run on devnet until the audit; BAG is live on mainnet. <Link href="/docs#bag-vs-potfolio" className="underline">What is the difference?</Link></>}
        action={
          <Link href="/portfolios/new" className="btn-primary inline-flex items-center gap-2 whitespace-nowrap">
            <span aria-hidden className="text-lg leading-none">+</span> Build your own
          </Link>
        }
      />

      {pots.data && pots.data.length > 0 && <MyPositions pots={pots.data} stats={stats.data} />}
      {/* Height held while the list loads, so nothing below jumps. */}
      <div className="min-h-[72px]">{pots.data && pots.data.length > 0 && <ProtocolStats pots={publicPots.filter(isCuratedPot)} />}</div>
      {(pots.isLoading || (pots.data && pots.data.length > 0)) && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Asset type">
            {TYPES.map((c) => (
              <button key={c.id} type="button" onClick={() => setType(c.id)} aria-pressed={type === c.id} className={`${CHIP} ${type === c.id ? CHIP_ACTIVE : CHIP_IDLE}`}>
                {c.label}
              </button>
            ))}
            {communityCount > 0 && (
              <button type="button" onClick={() => setCommunity((v) => !v)} aria-pressed={community} className={`${CHIP} ${community ? CHIP_ACTIVE : CHIP_IDLE}`} title="POTfolios made by other people, including test Pots">
                Community ({communityCount})
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-sm text-pot-muted" role="group" aria-label="Sort">
            <span>Sort</span>
            <div className="flex rounded-full border border-pot-border bg-pot-card p-0.5">
              {SORTS.map((x) => (
                <button key={x.id} type="button" onClick={() => setSort(x.id)} aria-pressed={sort === x.id} className={`${SEG} ${sort === x.id ? 'bg-pot-accent font-semibold text-pot-dark' : 'text-pot-muted hover:text-pot-ink'}`}>
                  {x.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {pots.isError && (
        <p className="text-pot-muted">
          Could not load POTfolios: {String(pots.error)}. Refresh the page to try again.
        </p>
      )}
      {pots.data && pots.data.length === 0 && (
        <div className="rounded-3xl border border-pot-border bg-pot-card p-8 text-center">
          <p className="text-base text-pot-muted">No POTfolios here yet.</p>
          <Link href="/portfolios/new" className="btn-primary mt-5 inline-block">
            Build the first one
          </Link>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link href="/portfolios/new" className="flex min-h-[180px] flex-col justify-between rounded-3xl border-2 border-dashed border-pot-border p-5 transition duration-200 ease-pot hover:border-pot-accent">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-pot-accent text-xl font-semibold text-pot-dark" aria-hidden>+</span>
          <span>
            <span className="block font-display text-xl font-semibold text-white">Build your own POTfolio</span>
            <span className="mt-1 block text-sm text-pot-muted">Pick the assets, set the weights, get one token for the whole basket.</span>
          </span>
        </Link>
        {!community && bagRows.map((b) => <BagCard key={`bag-${b.slug}`} bag={b} />)}
        {pots.isLoading && <PotCardSkeletonGrid count={6} />}
        {shown.map((p) => <PotCard key={p.address.toBase58()} pot={p} prices={prices.data ?? {}} list={stats.data?.[p.address.toBase58()]} />)}
      </div>

      <div className="mt-10">
        <PotSizeGuide />
      </div>

      <section className="mt-14 rounded-[28px] bg-pot-accent p-8 text-[#1A120C]">
        <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">Have a thesis? Turn it into a token.</h2>
        <p className="mt-3 max-w-[40em] text-[15px] sm:text-base">
          Pick the assets, set the weights, share the link. You earn on every deposit and never hold anyone&apos;s money.
        </p>
        <Link href="/portfolios/new" className="mt-6 inline-block rounded-full border border-current px-5 py-2.5 text-sm font-semibold">
          Build a POTfolio
        </Link>
      </section>
    </div>
  )
}
