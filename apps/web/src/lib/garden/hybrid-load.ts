import { HYBRID_RULES } from './config'
import { hybridCategories, hybridFixedIds, hybridLegIds, type HybridRaw } from './hybrid'

/** GET a CoinGecko API path (no leading slash) and return the parsed JSON. */
export type CoinGeckoGet = (path: string) => Promise<unknown>

const ONCHAIN_BATCH = 30
const PCT = 'price_change_percentage=7d,14d'

type Row = HybridRaw['markets'][number]
const trim = (m: Row): Row => ({
  id: m.id, symbol: m.symbol, name: m.name, image: m.image ?? null, current_price: m.current_price, market_cap: m.market_cap,
  price_change_percentage_7d_in_currency: m.price_change_percentage_7d_in_currency, price_change_percentage_14d_in_currency: m.price_change_percentage_14d_in_currency,
})

/**
 * Loads everything the Hybrid Pots need. Calls, in order:
 *   /coins/list?include_platform=true            coin id to Solana mint
 *   /coins/markets?ids=...                       the coins named in the definitions
 *   /coins/markets?category=...                  one call per category sleeve
 *   /onchain/networks/solana/tokens/multi/{...}  Solana liquidity and volume, 30 mints per call
 *   /companies/public_treasury/bitcoin           who holds bitcoin
 *   /coins/{id}/market_chart?days=90             one call per chosen leg; a failure only drops the history
 */
export async function loadHybridRaw(get: CoinGeckoGet, now: Date = new Date()): Promise<HybridRaw> {
  const list = (await get('coins/list?include_platform=true')) as { id?: string; platforms?: Record<string, string | null> | null }[]
  const sol = new Map<string, string>()
  for (const c of list) if (c.id && c.platforms?.solana) sol.set(c.id, c.platforms.solana)

  const rows = new Map<string, Row>()
  const fixed = (await get(`coins/markets?vs_currency=usd&per_page=250&ids=${hybridFixedIds().join(',')}&${PCT}`)) as Row[]
  for (const r of fixed) if (r?.id) rows.set(r.id, trim(r))

  const categories: Record<string, string[]> = {}
  for (const cat of hybridCategories()) {
    const all = (await get(`coins/markets?vs_currency=usd&per_page=250&category=${cat}&${PCT}`)) as Row[]
    const onSolana = all.filter(r => r?.id && sol.has(r.id) && (r.market_cap ?? 0) > 0).slice(0, HYBRID_RULES.categoryCandidates)
    categories[cat] = onSolana.map(r => r.id)
    for (const r of onSolana) if (!rows.has(r.id)) rows.set(r.id, trim(r))
  }

  const addresses: Record<string, string> = {}
  for (const id of rows.keys()) if (sol.has(id)) addresses[id] = sol.get(id)!
  const mints = Object.values(addresses)
  const onchain: HybridRaw['onchain'] = {}
  for (let i = 0; i < mints.length; i += ONCHAIN_BATCH) {
    const res = (await get(`onchain/networks/solana/tokens/multi/${mints.slice(i, i + ONCHAIN_BATCH).join(',')}`)) as { data?: { attributes?: { address?: string; total_reserve_in_usd?: string | number | null; volume_usd?: { h24?: string | number | null } } }[] }
    for (const d of res.data ?? []) {
      const a = d.attributes
      if (a?.address) onchain[a.address] = { reserveUsd: Math.round(Number(a.total_reserve_in_usd) || 0), volume24hUsd: Math.round(Number(a.volume_usd?.h24) || 0) }
    }
  }

  const treasury = (await get('companies/public_treasury/bitcoin')) as { companies?: HybridRaw['btcTreasury'] }
  const btcTreasury = (treasury.companies ?? []).map(c => ({ name: c.name, symbol: c.symbol, total_holdings: c.total_holdings }))

  const raw: HybridRaw = { observedAt: now.toISOString(), categories, markets: [...rows.values()], addresses, onchain, btcTreasury, history: {} }
  const history: Record<string, number[]> = {}
  for (const id of hybridLegIds(raw)) {
    try {
      const chart = (await get(`coins/${id}/market_chart?vs_currency=usd&days=${HYBRID_RULES.historyDays}&interval=daily`)) as { prices?: [number, number][] }
      const prices = (chart.prices ?? []).map(p => p[1]).filter(p => Number.isFinite(p) && p > 0)
      if (prices.length >= 2) history[id] = prices.map(p => Number(p.toPrecision(6)))
    } catch {
      // No history for this leg: its Pot is drawn without the 90-day lines.
    }
  }
  return { ...raw, history }
}
