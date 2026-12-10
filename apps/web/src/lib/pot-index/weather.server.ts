import { COINGECKO_ID_BY_SYMBOL } from '@/lib/pot-analytics/coingecko-ids'
import { fetchMarkets, marketMode } from '@/lib/pot-analytics/market.server'
import { assetByMint } from './registry'
import type { PotView } from './client'
import { potWeather, type PotWeather } from './weather'

/**
 * Weather for any POTfolio, the same language as the Solana Garden: each leg's real CoinGecko
 * 7d / 30d price change, weighted by the POTfolio's target weights. One /coins/markets call for
 * every leg of every Pot asked for (cached 60 s in market.server.ts).
 */
export async function weatherForPots(pots: PotView[]): Promise<Record<string, PotWeather>> {
  if (marketMode() === 'off' || pots.length === 0) return {}
  const idFor = (mint: string) => {
    const sym = assetByMint(mint)?.symbol?.toUpperCase()
    return sym ? COINGECKO_ID_BY_SYMBOL[sym] ?? null : null
  }
  const ids = [...new Set(pots.flatMap((p) => p.legs.map((l) => idFor(l.mint.toBase58())).filter((x): x is string => !!x)))]
  const markets = await fetchMarkets(ids)
  const out: Record<string, PotWeather> = {}
  for (const p of pots) {
    const legs = p.legs.map((l) => {
      const m = markets[idFor(l.mint.toBase58()) ?? '']
      return { weight: l.weightBps / 10_000, change7d: m?.change7dPct ?? null, change30d: m?.change30dPct ?? null }
    })
    const w = potWeather(legs)
    if (w) out[p.indexMint.toBase58()] = w
  }
  return out
}

