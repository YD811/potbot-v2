import { POT_INDEX_SETTINGS } from './registry'
import { GARDEN_POT_SYMBOLS } from '@/lib/garden/devnet-pots'
import { assetByMint } from './registry'
import type { PotView } from './client'

/**
 * Garden mode: every POTfolio is a plant. Its level is a pure function of the
 * value held in the Pot (supply × NAV), so it can be read from chain and never faked.
 */
export type PlantSeries = 'pink' | 'purple' | 'blue' | 'coral'
export type PlantStage = 1 | 2 | 3 | 4 | 5 | 6

/** `unlocks`: what reaching the level gives the POTfolio. Rolling out after the Fair (off-chain first, fee tier in program v2). */
export const STAGES: { level: PlantStage; name: string; minUsd: number; label: string; unlocks: string }[] = [
  { level: 1, name: 'Seedling', minUsd: 0, label: '$0', unlocks: 'Shareable by link' },
  { level: 2, name: 'Sprout', minUsd: 1_000, label: '$1k', unlocks: 'Public catalog and leaderboard' },
  { level: 3, name: 'Bud', minUsd: 10_000, label: '$10k', unlocks: 'Verified badge, share card' },
  { level: 4, name: 'Bloom', minUsd: 50_000, label: '$50k', unlocks: 'Featured, DEX pool seeded' },
  { level: 5, name: 'Full Bloom', minUsd: 250_000, label: '$250k', unlocks: 'Managed mode for the creator' },
  { level: 6, name: 'Mature Tree', minUsd: 1_000_000, label: '$1M', unlocks: 'Community mode, lower protocol fee' },
]

export function stageForUsd(navUsd: number): PlantStage {
  let s: PlantStage = 1
  for (const st of STAGES) if (navUsd >= st.minUsd) s = st.level
  return s
}

const SERIES_BY_CATEGORY: Record<string, PlantSeries> = {
  crypto: 'pink',
  solana: 'purple',
  stock: 'blue',
  meme: 'coral',
  garden: 'purple',
}

export type PotCategory = 'crypto' | 'solana' | 'stock' | 'meme' | 'garden'

/** A Pot's category = the category carrying the most weight. */
export function potCategory(p: PotView): PotCategory {
  // Solana Garden narrative Pots are their own category, whatever their legs are.
  if (GARDEN_POT_SYMBOLS.has(p.symbol)) return 'garden'
  const w: Record<string, number> = {}
  for (const l of p.legs) {
    const c = assetByMint(l.mint.toBase58())?.category ?? 'crypto'
    w[c] = (w[c] ?? 0) + l.weightBps
  }
  return (Object.entries(w).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'crypto') as PotCategory
}

export function potSeries(p: PotView): PlantSeries {
  return SERIES_BY_CATEGORY[potCategory(p)] ?? 'pink'
}

/** Tight square crop: badges, icons, cards. */
export function plantSrc(series: PlantSeries, stage: PlantStage): string {
  return `/garden/${series}-${stage}.webp`
}

/** Same pot size at every level, only the plant grows: the Garden ladder and big displays. */
export function plantFullSrc(series: PlantSeries, stage: PlantStage): string {
  return `/garden/full/${series}-${stage}.webp`
}

/** Pocket Garden names the personal Pots it creates with this prefix. */
export const PERSONAL_POT_PREFIX = 'Garden · '

/**
 * A personal Pot: hidden from public lists, still open by its address. The Solana Garden Pots of
 * the registry carry the same prefix and are public, so they are told apart by their index mint.
 */
export function isPersonalPot(p: { name: string; indexMint: { toBase58(): string } }, publicGardenMints: Iterable<string> = Object.values(POT_INDEX_SETTINGS.gardenPots)): boolean {
  if (!p.name.startsWith(PERSONAL_POT_PREFIX)) return false
  const mint = p.indexMint.toBase58()
  for (const m of publicGardenMints) if (m === mint) return false
  return true
}

export type AssetType = 'crypto' | 'stock' | 'mixed'

/**
 * A tokenized stock, ETF or gold (xStocks and the like): registry category `stock`, or an xStock name
 * (some sector assets sit in another category but are still stocks, e.g. Circle xStock in RWA).
 */
export function isStockAsset(a: { category?: string; name?: string; symbol?: string } | undefined): boolean {
  if (!a) return false
  return a.category === 'stock' || /xstock/i.test(a.name ?? '')
}

/** Crypto, Stocks or Mixed: what the legs of a Pot are. Stocks = every leg a stock; Mixed = stocks and tokens. */
export function potAssetType(p: PotView): AssetType {
  let stock = 0
  let total = 0
  for (const l of p.legs) {
    total += l.weightBps
    if (isStockAsset(assetByMint(l.mint.toBase58()))) stock += l.weightBps
  }
  if (stock === 0) return 'crypto'
  return stock >= total ? 'stock' : 'mixed'
}

/**
 * The catalog filter. "Stocks" lists every Pot that holds a stock (stock-only and mixed), "Crypto" every
 * Pot without one, "Mixed" only the ones that hold both. So a hybrid Pot shows under Stocks and Mixed.
 */
export function matchesAssetFilter(type: AssetType, filter: string): boolean {
  if (filter === 'all') return true
  if (filter === 'stock') return type === 'stock' || type === 'mixed'
  return type === filter
}
