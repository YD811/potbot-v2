import { MAX_LEGS, prefillHref, wholePercents } from '@/lib/pot-index/prefill'
import type { GardenPot } from './types'

export const MIN_MAPPED_LEGS = 2
export const NOT_ENOUGH_ASSETS = 'Not enough of these assets on devnet yet'

/**
 * Legs for a POTfolio made from a sector: its tokens that exist as registered devnet assets
 * (matched by CoinGecko id), largest first, at most 5, weighted by their share of the mapped
 * market cap in whole percent summing to 100. Null when fewer than 2 tokens map.
 */
export function sectorLegs(
  members: Pick<GardenPot['members'][number], 'id' | 'marketCapUsd'>[],
  symbolByCoinId: ReadonlyMap<string, string>,
): { symbol: string; weight: number }[] | null {
  const seen = new Set<string>()
  const mapped: { symbol: string; mcap: number }[] = []
  for (const m of [...members].sort((a, b) => b.marketCapUsd - a.marketCapUsd)) {
    const symbol = symbolByCoinId.get(m.id)
    if (!symbol || seen.has(symbol) || !(m.marketCapUsd > 0)) continue
    seen.add(symbol)
    mapped.push({ symbol, mcap: m.marketCapUsd })
    if (mapped.length === MAX_LEGS) break
  }
  if (mapped.length < MIN_MAPPED_LEGS) return null
  const weights = wholePercents(mapped.map(m => m.mcap))
  return mapped.map((m, i) => ({ symbol: m.symbol, weight: weights[i] }))
}

/** Link to the create form prefilled with the sector's legs, or null when too few assets map. */
export function makePotfolioHref(pot: Pick<GardenPot, 'name' | 'members'>, symbolByCoinId: ReadonlyMap<string, string>): string | null {
  const legs = sectorLegs(pot.members, symbolByCoinId)
  return legs ? prefillHref(`${pot.name} Garden`, legs) : null
}
