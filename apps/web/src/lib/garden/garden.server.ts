import 'server-only'
import { labMode, MarketDataError } from '@/lib/long-tail/coingecko.server'
import { EXCLUDED_TOKENS, POTS, SOLANA_ECOSYSTEM_CATEGORY } from './config'
import { buildPots, buildTreasury, gardenNote, solanaNativeIds, type MarketRow, type TreasuryRaw } from './build'
import { GARDEN_SNAPSHOT } from './snapshot'
import { buildClimate, seriesChange, type MarketInput } from './season'
import { buildHybridPots } from './hybrid'
import { loadHybridRaw } from './hybrid-load'
import type { GardenSnapshot, HybridPot } from './types'

const BASE = 'https://pro-api.coingecko.com/api/v3/'
const TIMEOUT_MS = 10_000
/** Whole garden is rebuilt at most every 30 minutes per server instance (about 16 CoinGecko calls per rebuild). */
const TTL_MS = 30 * 60_000
const SOLANA_PAGES = 4

export async function cg<T>(path: string, fetchImpl: typeof fetch): Promise<T> {
  const key = process.env.COINGECKO_PRO_API_KEY
  if (!key) throw new MarketDataError(503, 'Market data provider not configured')
  let res: Response
  try {
    res = await fetchImpl(BASE + path, {
      headers: { accept: 'application/json', 'x-cg-pro-api-key': key },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    throw new MarketDataError(504, timedOut ? 'CoinGecko did not respond in time' : 'CoinGecko is unreachable')
  }
  if (res.status === 429) throw new MarketDataError(429, 'CoinGecko rate limit reached, retry shortly', Number(res.headers.get('retry-after')) || 30)
  if (res.status === 401 || res.status === 403) throw new MarketDataError(503, 'Market data provider rejected the server credentials')
  if (!res.ok) throw new MarketDataError(502, `CoinGecko returned HTTP ${res.status} for ${path.split('?')[0]}`)
  try {
    return (await res.json()) as T
  } catch {
    throw new MarketDataError(502, 'Invalid market data response')
  }
}

/** Solana-native ids from the full coin list (one large call), cached for a day. */
let nativeCache: { at: number; ids: Set<string> } | null = null
async function nativeList(fetchImpl: typeof fetch): Promise<Set<string>> {
  if (nativeCache && Date.now() - nativeCache.at < 24 * 3600_000) return nativeCache.ids
  const list = await cg<{ id?: string; platforms?: Record<string, unknown> }[]>('coins/list?include_platform=true', fetchImpl)
  const ids = solanaNativeIds(list)
  if (ids.size > 0) nativeCache = { at: Date.now(), ids }
  return ids
}

type GlobalRaw = { data?: { total_market_cap?: { usd?: number }; market_cap_change_percentage_24h_usd?: number; fear_and_greed_index?: { value?: number; sentiment?: string } } }
type GlobalChartRaw = { market_cap_chart?: { market_cap?: [number, number][] } }

/**
 * Whole-market climate from CoinGecko only: /global (Fear & Greed, total market cap) and
 * /global/market_cap_chart (daily history; needs the Analyst plan). Neither call can fail the garden:
 * without history the market has no season, without /global no Fear & Greed.
 */
async function marketClimate(fetchImpl: typeof fetch, warnings: string[]): Promise<MarketInput> {
  const [global, chart] = await Promise.all([
    cg<GlobalRaw>('global', fetchImpl).catch(() => null),
    cg<GlobalChartRaw>('global/market_cap_chart?vs_currency=usd&days=31', fetchImpl).catch(() => null),
  ])
  const fg = global?.data?.fear_and_greed_index
  const fearGreed = fg && typeof fg.value === 'number' && Number.isFinite(fg.value) ? { value: fg.value, sentiment: typeof fg.sentiment === 'string' ? fg.sentiment : '' } : null
  const series = chart?.market_cap_chart?.market_cap ?? []
  const now = global?.data?.total_market_cap?.usd ?? null
  const trend30d = seriesChange(series, 30, now)
  const momentum7d = seriesChange(series, 7, now)
  if (trend30d === null || momentum7d === null) warnings.push('Whole-market history was unavailable: the market has no season (no history).')
  return { trend30d: momentum7d === null ? null : trend30d, momentum7d: trend30d === null ? null : momentum7d, fearGreed }
}

/** The coin list is one large call: the Hybrid Pots keep it for a day. */
let coinListCache: { at: number; value: unknown } | null = null

/** Hybrid Pots from live data: about 20 more calls. A failure leaves the garden without them, never without the garden. */
async function liveHybrid(fetchImpl: typeof fetch, warnings: string[]): Promise<HybridPot[]> {
  try {
    const raw = await loadHybridRaw(async path => {
      if (!path.startsWith('coins/list')) return cg<unknown>(path, fetchImpl)
      if (coinListCache && Date.now() - coinListCache.at < 24 * 3600_000) return coinListCache.value
      const value = await cg<unknown>(path, fetchImpl)
      coinListCache = { at: Date.now(), value }
      return value
    })
    return buildHybridPots(raw)
  } catch {
    warnings.push('Hybrid Pots were unavailable on this refresh.')
    return []
  }
}

const markets = (q: string) => `coins/markets?vs_currency=usd&per_page=250&${q}`

export async function buildLiveGarden(fetchImpl: typeof fetch = fetch): Promise<GardenSnapshot> {
  const warnings: string[] = []
  const list = await cg<{ category_id?: string }[]>('coins/categories/list', fetchImpl)
  const known = new Set(list.map(c => c.category_id).filter((x): x is string => !!x))
  const resolved = new Map<string, string | null>()
  for (const p of POTS) {
    const hit = p.categories.find(c => known.has(c)) ?? null
    if (!hit) warnings.push(`No CoinGecko category found for ${p.name} (tried ${p.categories.join(', ')}).`)
    resolved.set(p.id, hit)
  }
  if (!known.has(SOLANA_ECOSYSTEM_CATEGORY)) throw new MarketDataError(502, 'Solana ecosystem category missing on CoinGecko')

  const pages = await Promise.all(
    Array.from({ length: SOLANA_PAGES }, (_, i) =>
      cg<MarketRow[]>(markets(`category=${SOLANA_ECOSYSTEM_CATEGORY}&page=${i + 1}&sparkline=true&price_change_percentage=7d,14d,30d`), fetchImpl),
    ),
  )
  const solanaRows = pages.flat()
  const observedAt = new Date().toISOString()

  const cats = [...new Set([...resolved.values()].filter((c): c is string => !!c))]
  const [catRows, stableRows, treasuryRaw, coinList, market] = await Promise.all([
    Promise.all(cats.map(c => cg<MarketRow[]>(markets(`category=${c}&page=1`), fetchImpl).then(rows => [c, rows] as const))),
    known.has('stablecoins') ? cg<MarketRow[]>(markets('category=stablecoins&page=1'), fetchImpl) : Promise.resolve([] as MarketRow[]),
    cg<TreasuryRaw>('companies/public_treasury/solana', fetchImpl).catch(() => {
      warnings.push('Public treasury data for SOL was unavailable.')
      return null
    }),
    nativeList(fetchImpl).catch(() => {
      warnings.push('Could not load token platforms; Pots may include tokens bridged from other chains.')
      return null
    }),
    marketClimate(fetchImpl, warnings),
  ])
  const categoryIds = new Map<string, Set<string>>(catRows.map(([c, rows]) => [c, new Set(rows.map(r => r.id).filter((x): x is string => !!x))]))
  const excluded = new Set<string>(['solana', 'wrapped-solana', ...EXCLUDED_TOKENS.map(t => t.id), ...stableRows.map(r => r.id).filter((x): x is string => !!x)])

  const pots = buildPots(solanaRows, categoryIds, resolved, excluded, coinList && coinList.size ? coinList : null)
  const solRow = solanaRows.find(r => r.id === 'solana')
  const treasury = treasuryRaw ? buildTreasury(treasuryRaw, solRow) : null
  const hybrid = await liveHybrid(fetchImpl, warnings)
  return { mode: 'live', observedAt, servedAt: new Date().toISOString(), pots, treasury, note: gardenNote(pots), warnings, climate: buildClimate(pots, market), hybrid }
}

let cached: { at: number; value: GardenSnapshot } | null = null
let inflight: Promise<GardenSnapshot> | null = null

export async function getGarden(): Promise<GardenSnapshot> {
  if (labMode() !== 'live') return { ...GARDEN_SNAPSHOT, mode: 'snapshot', servedAt: new Date().toISOString() }
  if (cached && Date.now() - cached.at < TTL_MS) return { ...cached.value, servedAt: new Date().toISOString() }
  if (!inflight) {
    inflight = buildLiveGarden()
      .then(v => {
        cached = { at: Date.now(), value: v }
        return v
      })
      .finally(() => {
        inflight = null
      })
  }
  try {
    return await inflight
  } catch (e) {
    // Serve the last good garden rather than nothing; the page shows its age.
    if (cached) return { ...cached.value, servedAt: new Date().toISOString(), warnings: [...cached.value.warnings, 'Showing the last successful update; the latest refresh failed.'] }
    if (GARDEN_SNAPSHOT.pots.length) {
      return { ...GARDEN_SNAPSHOT, mode: 'snapshot', servedAt: new Date().toISOString(), warnings: [...GARDEN_SNAPSHOT.warnings, 'Live CoinGecko refresh failed; showing the recorded snapshot.'] }
    }
    throw e
  }
}
