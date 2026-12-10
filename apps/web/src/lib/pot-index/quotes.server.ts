import 'server-only'
import registry from './assets.devnet.json'
import { fetchHermesPrices } from './pyth-post'
import { COINGECKO_IDS, fetchOraclePrices, PRICE_ORACLE, type PriceOracle } from './coingecko-oracle.server'

/**
 * Display prices for listed assets: NAV, charts, history. Never used to price an instruction.
 *
 * The primary source is the one the program is priced by (PRICE_ORACLE): CoinGecko by default, the
 * same numbers the oracle authority writes on-chain. The other source is the fallback, so the
 * pages keep working when the primary is down. `source` says which one answered; `oracle` says
 * which one transactions use. When they differ, what is shown is not what a deposit would get.
 */

export type Quote = { price: number; conf: number; publishTime: number }
export type Quotes = { prices: Record<string, Quote>; source: PriceOracle; oracle: PriceOracle }

const FEED_TO_SYMBOL: Record<string, string> = Object.fromEntries(
  Object.values(registry.assets as Record<string, { symbol: string; feedId: string }>).map((a) => [a.feedId.toLowerCase(), a.symbol]),
)

let publicCache: { at: number; data: Record<string, number> } | null = null
const downUntil: Record<PriceOracle, number> = { coingecko: 0, pyth: 0 }

/** Keyless CoinGecko, for the Pyth-mode fallback only (a deployment in Pyth mode may have no CoinGecko key). */
async function coingeckoPublic(ids: string[]): Promise<Record<string, Quote>> {
  if (!publicCache || Date.now() - publicCache.at > 60_000) {
    const coins = Array.from(new Set(Object.values(COINGECKO_IDS))).join(',')
    const r = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${coins}&vs_currencies=usd`, { headers: { accept: 'application/json' }, cache: 'no-store' })
    if (!r.ok) throw new Error(`coingecko ${r.status}`)
    const j = (await r.json()) as Record<string, { usd?: number }>
    const bySymbol: Record<string, number> = {}
    for (const [sym, id] of Object.entries(COINGECKO_IDS)) {
      const v = j[id]?.usd
      if (typeof v === 'number' && v > 0) bySymbol[sym] = v
    }
    publicCache = { at: Date.now(), data: bySymbol }
  }
  const out: Record<string, Quote> = {}
  for (const id of ids) {
    const p = FEED_TO_SYMBOL[id] ? publicCache.data[FEED_TO_SYMBOL[id]] : undefined
    // publishTime 0: not what transactions are priced by, so the UI must not offer to mint on it.
    if (p) out[id] = { price: p, conf: 0, publishTime: 0 }
  }
  return out
}

async function from(source: PriceOracle, ids: string[]): Promise<Record<string, Quote>> {
  if (source === 'pyth') return fetchHermesPrices(ids)
  return PRICE_ORACLE === 'coingecko' ? fetchOraclePrices(ids) : coingeckoPublic(ids)
}

export async function fetchQuotes(feedIds: string[]): Promise<Quotes> {
  const ids = Array.from(new Set(feedIds.map((f) => f.toLowerCase())))
  const primary = PRICE_ORACLE
  const fallback: PriceOracle = primary === 'coingecko' ? 'pyth' : 'coingecko'
  if (ids.length === 0) return { prices: {}, source: primary, oracle: primary }
  let last: unknown = new Error('no price source available')
  for (const source of [primary, fallback]) {
    // In CoinGecko mode Hermes is only the display fallback: no key, no call.
    if (source === 'pyth' && primary === 'coingecko' && !process.env.PYTH_API_KEY) continue
    if (Date.now() < downUntil[source]) continue
    try {
      const prices = await from(source, ids)
      if (Object.keys(prices).length > 0) return { prices, source, oracle: primary }
    } catch (e) {
      last = e
      // Do not hammer a source that is down or not entitled.
      downUntil[source] = Date.now() + (source === 'pyth' ? 5 * 60_000 : 30_000)
    }
  }
  throw last
}
