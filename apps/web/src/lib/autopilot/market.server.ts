/**
 * Live market data for the Autopilot checks.
 *
 * CoinGecko (core): /coins/markets for every leg in one call: price, last_updated, 24h volume,
 * 7d and 30d change. The Pro API is used when COINGECKO_PRO_API_KEY is set, the public API
 * otherwise. Second source per leg, independent of CoinGecko: the Jupiter Price API for the
 * mainnet token that the leg tracks, else the pot program's own PriceFeed account when it is fresh.
 *
 * A decision is never made on recorded or fallback data: if CoinGecko fails, the run is skipped.
 */
import { Connection, PublicKey } from '@solana/web3.js'
import { bytesToFeedId, type PotView } from '@/lib/pot-index/client'
import { feedSource, priceFeedPda } from '@/lib/pot-index/coingecko-oracle.server'
import type { LegMarket } from './checks'
import { COINGECKO_ID_BY_SYMBOL } from '@/lib/pot-analytics/coingecko-ids'
import { GARDEN_DEVNET_ASSETS } from '@/lib/garden/devnet-pots'
import { HYBRID_DEVNET_ASSETS } from '@/lib/garden/hybrid-devnet'

/** CoinGecko ids of the assets the pot legs track (devnet test mints mirror these). */
export const COINGECKO_IDS: Record<string, string> = {
  SOL: 'solana',
  BTC: 'bitcoin',
  ETH: 'ethereum',
  BNB: 'binancecoin',
  XRP: 'ripple',
  JITOSOL: 'jito-staked-sol',
  PYTH: 'pyth-network',
  DOGE: 'dogecoin',
  TSLAX: 'tesla-xstock',
  QQQX: 'nasdaq-xstock',
  // Long tail: the pot oracle prices these from DEX pools by mint; the market checks need the coin id.
  JUP: 'jupiter-exchange-solana',
  BONK: 'bonk',
  WIF: 'dogwifcoin',
}

/** Garden and Hybrid legs carry the real mainnet mint of the token they track. */
const GARDEN_MINTS: Record<string, string> = Object.fromEntries(
  [...GARDEN_DEVNET_ASSETS, ...HYBRID_DEVNET_ASSETS].map((a) => [a.symbol.toUpperCase(), a.mint]),
)

/** Mainnet mints for the Jupiter cross-check (only tokens that track the same asset 1:1). */
const JUPITER_MINTS: Record<string, string> = {
  SOL: 'So11111111111111111111111111111111111111112',
  JITOSOL: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
  PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
  BTC: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
}

const ORACLE_MAX_AGE_SEC = 15 * 60

interface CgMarket {
  id: string
  current_price: number | null
  last_updated: string | null
  total_volume: number | null
  price_change_percentage_7d_in_currency?: number | null
  price_change_percentage_30d_in_currency?: number | null
}

export function coingeckoBase(): { base: string; headers: Record<string, string>; plan: 'pro' | 'public' } {
  const key = process.env.COINGECKO_PRO_API_KEY
  return key
    ? { base: 'https://pro-api.coingecko.com/api/v3', headers: { accept: 'application/json', 'x-cg-pro-api-key': key }, plan: 'pro' }
    : { base: 'https://api.coingecko.com/api/v3', headers: { accept: 'application/json' }, plan: 'public' }
}

export async function fetchCoingeckoMarkets(ids: string[]): Promise<Map<string, CgMarket>> {
  const { base, headers } = coingeckoBase()
  const url = `${base}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids.join(','))}&price_change_percentage=7d,30d&per_page=250`
  const r = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`CoinGecko ${r.status}`)
  const rows = (await r.json()) as CgMarket[]
  return new Map(rows.map((x) => [x.id, x]))
}

async function jupiterPrices(mints: string[]): Promise<Record<string, number>> {
  if (!mints.length) return {}
  try {
    const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${mints.join(',')}`, { cache: 'no-store', signal: AbortSignal.timeout(8_000) })
    if (!r.ok) return {}
    const j = (await r.json()) as Record<string, { usdPrice?: number }>
    return Object.fromEntries(Object.entries(j).flatMap(([k, v]) => (typeof v?.usdPrice === 'number' ? [[k, v.usdPrice]] : [])))
  } catch {
    return {}
  }
}

/**
 * PriceFeed account (the pot program's oracle, written from CoinGecko): price * 10^expo, publish_time.
 * Layout (state.rs): discriminator 8 | feed_id 32 | price i64 | conf u64 | expo i32 | publish_time i64 | ...
 */
const PRICE_FEED_MIN_LEN = 8 + 32 + 8 + 8 + 4 + 8
async function oraclePrices(connection: Connection, feedIds: string[]): Promise<Record<string, { usd: number; publishTime: number }>> {
  const pdas = feedIds.map((f) => priceFeedPda(f))
  const infos = await connection.getMultipleAccountsInfo(pdas, 'confirmed').catch(() => [] as null[])
  const out: Record<string, { usd: number; publishTime: number }> = {}
  infos.forEach((info) => {
    if (!info || info.data.length < PRICE_FEED_MIN_LEN) return
    const d = info.data
    const feed = bytesToFeedId(d.subarray(8, 40))
    const price = d.readBigInt64LE(40)
    const expo = d.readInt32LE(56)
    const publishTime = Number(d.readBigInt64LE(60))
    out[feed.toLowerCase()] = { usd: Number(price) * 10 ** expo, publishTime }
  })
  return out
}

export interface PotMarket {
  legs: LegMarket[]
  missing: string[]
  plan: 'pro' | 'public'
}

/** Market data for every leg of `pot`. Throws only if CoinGecko itself is unreachable. */
export async function potMarket(connection: Connection, pot: PotView, blockedMints: PublicKey[] = []): Promise<PotMarket> {
  const legInfo = pot.legs.map((l) => {
    const src = feedSource(l.feedId)
    const symbol = src?.symbol ?? ''
    // The oracle's own coin id first; else ours by symbol (covers tokens the oracle prices by mint).
    return {
      leg: l,
      symbol,
      id: src?.coingeckoId ?? COINGECKO_IDS[symbol] ?? COINGECKO_ID_BY_SYMBOL[symbol.toUpperCase()],
      jupMint: src?.jupiterMint ?? JUPITER_MINTS[symbol] ?? GARDEN_MINTS[symbol.toUpperCase()],
    }
  })
  // No coin id: no market data for the checks. Reported, never priced from a guess.
  const missing = legInfo.filter((x) => !x.id).map((x) => x.symbol || x.leg.mint.toBase58())
  const ids = Array.from(new Set(legInfo.map((x) => x.id).filter((x): x is string => !!x)))
  const [cg, jup, oracle] = await Promise.all([
    fetchCoingeckoMarkets(ids),
    jupiterPrices(Array.from(new Set(legInfo.map((x) => x.jupMint).filter((x): x is string => !!x)))),
    oraclePrices(connection, pot.legs.map((l) => l.feedId)),
  ])
  const nowSec = Math.floor(Date.now() / 1000)
  const blocked = new Set(blockedMints.map((m) => m.toBase58()))
  const legs: LegMarket[] = []
  for (const { leg, symbol, id, jupMint } of legInfo) {
    const m = id ? cg.get(id) : undefined
    if (!id || !m || !m.current_price) {
      missing.push(symbol || leg.mint.toBase58())
      continue
    }
    const jp = jupMint ? jup[jupMint] : undefined
    const or = oracle[leg.feedId.toLowerCase()]
    const orFresh = or && nowSec - or.publishTime <= ORACLE_MAX_AGE_SEC
    legs.push({
      symbol,
      coingeckoId: id,
      weightBps: leg.weightBps,
      priceUsd: m.current_price,
      updatedAt: m.last_updated ? Math.floor(Date.parse(m.last_updated) / 1000) : 0,
      change7dPct: m.price_change_percentage_7d_in_currency ?? null,
      change30dPct: m.price_change_percentage_30d_in_currency ?? null,
      volume24hUsd: m.total_volume ?? null,
      secondPriceUsd: jp ?? (orFresh ? or.usd : null),
      secondSource: jp ? 'jupiter' : orFresh ? 'oracle' : undefined,
      blocked: blocked.has(leg.mint.toBase58()),
    })
  }
  return { legs, missing: Array.from(new Set(missing)), plan: coingeckoBase().plan }
}
