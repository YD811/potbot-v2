import 'server-only'
import { Connection, PublicKey } from '@solana/web3.js'
import { fetchPot, fetchPotBalances } from '@/lib/pot-index/client'
import { assetByMint, POT_INDEX_SETTINGS } from '@/lib/pot-index/registry'
import { MarketDataError } from '@/lib/long-tail/coingecko.server'
import { COINGECKO_ID_BY_SYMBOL, SOL_COINGECKO_ID } from './coingecko-ids'
import { basketSeries, unitsPerShare, windowResult } from './compute'
import { coinIdForMint, fetchMarkets, fetchPriceHistory, marketMode } from './market.server'
import { WINDOWS, type AnalyticsLeg, type AnalyticsResponse, type CoinMarket, type PricePoint } from './types'

export class PotNotFound extends Error {}

function rpc() {
  return new Connection(process.env.NEXT_PUBLIC_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')
}

const isMainnet = () => POT_INDEX_SETTINGS.cluster === 'mainnet-beta' || POT_INDEX_SETTINGS.cluster === 'mainnet'

async function resolveId(mint: string, symbol: string): Promise<{ id: string | null; source: AnalyticsLeg['idSource'] }> {
  if (isMainnet()) {
    const id = await coinIdForMint(mint)
    if (id) return { id, source: 'contract' }
  }
  const id = COINGECKO_ID_BY_SYMBOL[symbol.toUpperCase()] ?? null
  return { id, source: id ? 'symbol-map' : null }
}

/**
 * Everything the analytics panel needs that does not depend on the wallet: on-chain basket per
 * index token, CoinGecko market data and history per leg, the SOL reference, and per-window
 * growth with each leg's contribution.
 */
export async function potAnalytics(mintStr: string): Promise<AnalyticsResponse> {
  const connection = rpc()
  const pot = await fetchPot(connection, new PublicKey(mintStr))
  if (!pot) throw new PotNotFound('POTfolio not found')
  const bal = await fetchPotBalances(connection, pot)
  const supply = bal.supply / 1e6
  const cashUsd = bal.cash / 1e6

  const base = pot.legs.map((l, i) => {
    const mint = l.mint.toBase58()
    const a = assetByMint(mint)
    const amount = bal.legs[i] / 10 ** l.decimals
    return { mint, symbol: a?.symbol ?? mint.slice(0, 4), name: a?.name ?? mint, weightBps: l.weightBps, amount, unitsPerShare: unitsPerShare(amount, supply) }
  })

  const mode = marketMode()
  let offReason: string | null = mode === 'off' ? 'CoinGecko market data is not enabled on this deployment.' : null
  let markets: Record<string, CoinMarket> = {}
  const histories: Record<string, PricePoint[]> = {}
  const ids: { id: string | null; source: AnalyticsLeg['idSource'] }[] = base.map(() => ({ id: null, source: null }))
  let observedAt: string | null = null

  if (mode === 'live') {
    try {
      const resolved = await Promise.all(base.map((b) => resolveId(b.mint, b.symbol)))
      resolved.forEach((r, i) => (ids[i] = r))
      const wanted = Array.from(new Set([...resolved.map((r) => r.id).filter((x): x is string => !!x), SOL_COINGECKO_ID]))
      const [m, ...hs] = await Promise.all([fetchMarkets(wanted), ...wanted.map((id) => fetchPriceHistory(id, 90))])
      markets = m
      wanted.forEach((id, i) => (histories[id] = hs[i]))
      observedAt = new Date().toISOString()
    } catch (e) {
      offReason = e instanceof MarketDataError ? e.message : 'CoinGecko data could not be loaded.'
      markets = {}
    }
  }

  const legs: AnalyticsLeg[] = base.map((b, i) => {
    const id = ids[i].id
    return {
      ...b,
      coingeckoId: id,
      idSource: ids[i].source,
      market: id ? markets[id] ?? null : null,
      history: id ? histories[id] ?? [] : [],
    }
  })
  const sol = { market: markets[SOL_COINGECKO_ID] ?? null, history: histories[SOL_COINGECKO_ID] ?? [] }
  const cashPerShare = supply > 0 ? cashUsd / supply : 0
  const now = Math.floor(Date.now() / 1000)
  const live = Object.keys(histories).length > 0

  return {
    mode: live ? 'live' : 'off',
    offReason: live ? null : offReason,
    observedAt,
    pot: { mint: mintStr, symbol: pot.symbol, supply, cashUsd, cashPerShare },
    legs,
    sol,
    basket: live ? basketSeries(legs, cashPerShare) : [],
    windows: live ? WINDOWS.map((w) => windowResult(legs, cashPerShare, sol.history, now, w)) : [],
  }
}
