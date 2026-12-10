import 'server-only'
import { labMode, MarketDataError, UPSTREAM_TIMEOUT_MS } from '@/lib/long-tail/coingecko.server'
import type { CoinMarket, PricePoint } from './types'

/**
 * CoinGecko coin-level market data (`/coins/markets`, `/coins/{id}/market_chart`,
 * `/coins/solana/contract/{mint}`). Same server-only key and switch as the Lab: without both,
 * market data is off and the page says so instead of showing anything made up.
 */
const BASE_URL = 'https://pro-api.coingecko.com/api/v3/'
const CACHE_LIMIT = 256
export const TTL = { markets: 60_000, chart: 10 * 60_000, contract: 24 * 3600_000 }

const cache = new Map<string, { expires: number; value: unknown }>()
const pending = new Map<string, Promise<unknown>>()

export function marketMode(): 'live' | 'off' {
  return labMode() === 'live' ? 'live' : 'off'
}

/** Exposed for tests only. */
export function __resetMarketCache() {
  cache.clear()
  pending.clear()
}

export async function cgGet(path: string, ttlMs: number, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  const key = process.env.COINGECKO_PRO_API_KEY
  if (!key) throw new MarketDataError(503, 'Market data provider not configured')
  const hit = cache.get(path)
  if (hit && hit.expires > Date.now()) return hit.value
  const active = pending.get(path)
  if (active) return active
  const task = (async () => {
    let res: Response
    try {
      res = await fetchImpl(BASE_URL + path, {
        headers: { accept: 'application/json', 'x-cg-pro-api-key': key },
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      })
    } catch {
      throw new MarketDataError(504, 'CoinGecko is unreachable')
    }
    if (!res.ok) {
      if (res.status === 404) throw new MarketDataError(404, 'Not found on CoinGecko')
      if (res.status === 429) throw new MarketDataError(429, 'CoinGecko rate limit reached, retry shortly', 30)
      if (res.status === 401 || res.status === 403) throw new MarketDataError(503, 'Market data provider rejected the server credentials')
      throw new MarketDataError(502, 'CoinGecko returned an error')
    }
    const value = await res.json().catch(() => {
      throw new MarketDataError(502, 'Invalid market data response')
    })
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
    cache.set(path, { expires: Date.now() + ttlMs, value })
    return value
  })()
  pending.set(path, task)
  try {
    return await task
  } finally {
    pending.delete(path)
  }
}

function n(v: unknown): number | null {
  const x = typeof v === 'string' ? Number(v) : v
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}

export function mapMarket(row: Record<string, unknown>): CoinMarket {
  const spark = (row.sparkline_in_7d as { price?: unknown[] } | undefined)?.price ?? []
  return {
    id: String(row.id),
    symbol: String(row.symbol ?? '').toUpperCase(),
    name: String(row.name ?? ''),
    image: typeof row.image === 'string' ? row.image : null,
    priceUsd: n(row.current_price),
    marketCapUsd: n(row.market_cap) || null, // CoinGecko sends 0 when it has no market cap
    marketCapRank: n(row.market_cap_rank),
    fdvUsd: n(row.fully_diluted_valuation),
    volume24hUsd: n(row.total_volume),
    change1hPct: n(row.price_change_percentage_1h_in_currency),
    change24hPct: n(row.price_change_percentage_24h_in_currency),
    change7dPct: n(row.price_change_percentage_7d_in_currency),
    change30dPct: n(row.price_change_percentage_30d_in_currency),
    change1yPct: n(row.price_change_percentage_1y_in_currency),
    athUsd: n(row.ath),
    athChangePct: n(row.ath_change_percentage),
    sparkline7d: spark.map(n).filter((x): x is number => x !== null),
    lastUpdated: typeof row.last_updated === 'string' ? row.last_updated : null,
  }
}

/** One call for every coin id. Missing ids are simply absent from the result. */
export async function fetchMarkets(ids: string[], fetchImpl?: typeof fetch): Promise<Record<string, CoinMarket>> {
  if (ids.length === 0) return {}
  const q = `coins/markets?vs_currency=usd&ids=${[...ids].sort().join(',')}&sparkline=true&price_change_percentage=1h,24h,7d,30d,1y`
  const rows = await cgGet(q, TTL.markets, fetchImpl)
  if (!Array.isArray(rows)) throw new MarketDataError(502, 'Invalid market data response')
  const out: Record<string, CoinMarket> = {}
  for (const r of rows) if (r && typeof r === 'object') out[String((r as { id: unknown }).id)] = mapMarket(r as Record<string, unknown>)
  return out
}

/** Price history in USD, oldest first, seconds. 90 days gives hourly points on paid plans. */
export async function fetchPriceHistory(id: string, days = 90, fetchImpl?: typeof fetch): Promise<PricePoint[]> {
  const body = (await cgGet(`coins/${id}/market_chart?vs_currency=usd&days=${days}`, TTL.chart, fetchImpl)) as { prices?: unknown }
  if (!Array.isArray(body?.prices)) throw new MarketDataError(502, 'Invalid market chart response')
  const out: PricePoint[] = []
  for (const p of body.prices) {
    if (!Array.isArray(p)) continue
    const t = n(p[0])
    const v = n(p[1])
    if (t !== null && v !== null && v > 0) out.push([Math.floor(t / 1000), v])
  }
  return out.sort((a, b) => a[0] - b[0])
}

/** Mainnet: CoinGecko coin id for a Solana mint, or null if CoinGecko does not list it. */
export async function coinIdForMint(mint: string, fetchImpl?: typeof fetch): Promise<string | null> {
  try {
    const body = (await cgGet(`coins/solana/contract/${mint}`, TTL.contract, fetchImpl)) as { id?: unknown }
    return typeof body?.id === 'string' ? body.id : null
  } catch (e) {
    if (e instanceof MarketDataError && e.status === 404) return null
    throw e
  }
}
