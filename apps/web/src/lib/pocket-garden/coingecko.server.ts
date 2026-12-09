import 'server-only'
import snapshot from './fixtures/markets-snapshot.json'
import { COINGECKO_IDS, type CoinMarket, type MarketPayload } from './market'

/**
 * Live CoinGecko /coins/markets when the server has the Pro key and the Long Tail switch is on,
 * otherwise a recorded and clearly labelled snapshot (captured 2026-12-09) so previews never break.
 * The key stays on the server.
 */
export function marketMode(): 'live' | 'snapshot' {
  return process.env.LONG_TAIL_API_ENABLED === 'true' && !!process.env.COINGECKO_PRO_API_KEY ? 'live' : 'snapshot'
}

let cache: { at: number; value: MarketPayload } | null = null
const TTL_MS = 60_000

function bySymbol(coins: CoinMarket[]): Record<string, CoinMarket> {
  const out: Record<string, CoinMarket> = {}
  for (const [sym, id] of Object.entries(COINGECKO_IDS)) {
    const c = coins.find((x) => x.id === id)
    if (c) out[sym] = c
  }
  return out
}

function fromSnapshot(): MarketPayload {
  return { mode: 'snapshot', capturedAt: snapshot.capturedAt, bySymbol: bySymbol(snapshot.coins as CoinMarket[]) }
}

export async function getMarkets(fetchImpl: typeof fetch = fetch): Promise<MarketPayload> {
  if (marketMode() !== 'live') return fromSnapshot()
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value
  try {
    const ids = Array.from(new Set(Object.values(COINGECKO_IDS))).join(',')
    const url = `https://pro-api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&sparkline=true&price_change_percentage=24h,7d,30d`
    const r = await fetchImpl(url, {
      headers: { accept: 'application/json', 'x-cg-pro-api-key': process.env.COINGECKO_PRO_API_KEY! },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    })
    if (!r.ok) throw new Error(`coingecko ${r.status}`)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = (await r.json()) as any[]
    const coins: CoinMarket[] = raw.map((c) => ({
      id: c.id,
      symbol: c.symbol,
      name: c.name,
      image: c.image,
      current_price: c.current_price,
      price_change_percentage_24h_in_currency: c.price_change_percentage_24h_in_currency ?? null,
      price_change_percentage_7d_in_currency: c.price_change_percentage_7d_in_currency ?? null,
      price_change_percentage_30d_in_currency: c.price_change_percentage_30d_in_currency ?? null,
      last_updated: c.last_updated,
      // hourly 7d sparkline thinned to every 6h, plenty for a tiny chart
      sparkline: ((c.sparkline_in_7d?.price ?? []) as number[]).filter((_, i) => i % 6 === 0),
    }))
    const value: MarketPayload = { mode: 'live', capturedAt: new Date().toISOString(), bySymbol: bySymbol(coins) }
    cache = { at: Date.now(), value }
    return value
  } catch {
    return fromSnapshot()
  }
}
