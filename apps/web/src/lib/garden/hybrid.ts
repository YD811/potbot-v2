import { EXCLUDED_TOKENS, HYBRID_DENYLIST, HYBRID_POTS, HYBRID_RULES, STAGES, TREASURY_XSTOCK, XSTOCK_ISSUER, type HybridPotDef, type Sleeve } from './config'
import { conditionFor, rawStage, stageWithHysteresis } from './state'
import type { HybridLeg, HybridPot } from './types'

/** Everything the Hybrid Pots are built from, as recorded from CoinGecko. */
export type HybridRaw = {
  observedAt: string
  /** Category id to its largest coins with a Solana address, largest first. */
  categories: Record<string, string[]>
  markets: {
    id: string
    symbol?: string
    name?: string
    image?: string | null
    current_price?: number | null
    market_cap?: number | null
    price_change_percentage_7d_in_currency?: number | null
    price_change_percentage_14d_in_currency?: number | null
  }[]
  /** Coin id to its Solana mint (from /coins/list?include_platform=true). */
  addresses: Record<string, string>
  /** Solana mint to its DEX liquidity and 24h volume (from /onchain/networks/solana/tokens/multi). */
  onchain: Record<string, { reserveUsd: number; volume24hUsd: number }>
  /** Companies from /companies/public_treasury/bitcoin. */
  btcTreasury: { name?: string; symbol?: string; total_holdings?: number }[]
  /** Coin id to daily prices, oldest first (from /coins/{id}/market_chart). May be missing. */
  history?: Record<string, number[]>
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const blocked = new Set<string>([...HYBRID_DENYLIST, ...EXCLUDED_TOKENS.map(t => t.id)])

/** The onchain gate: a leg must have real liquidity and volume on Solana, not just an address. */
export function passesGate(o: { reserveUsd: number; volume24hUsd: number } | undefined): boolean {
  return !!o && o.reserveUsd >= HYBRID_RULES.minReserveUsd && o.volume24hUsd >= HYBRID_RULES.minSolanaVolumeUsd
}

/** Candidate coin ids of a sleeve, in the order of its source. */
export function sleeveCandidates(sleeve: Sleeve, raw: Pick<HybridRaw, 'categories' | 'btcTreasury'>): string[] {
  const src = sleeve.source
  if ('ids' in src) return [...src.ids]
  if ('category' in src) {
    const cats = Array.isArray(src.category) ? src.category : [src.category]
    return [...new Set(cats.flatMap(c => (raw.categories[c] ?? []).slice(0, HYBRID_RULES.categoryCandidates)))]
  }
  // Only bitcoin treasuries are recorded today; a company counts only through the explicit map.
  if (src.treasury !== 'bitcoin') return []
  return [...raw.btcTreasury]
    .sort((a, b) => (num(b.total_holdings) ?? 0) - (num(a.total_holdings) ?? 0))
    .map(c => (c.symbol ? TREASURY_XSTOCK[c.symbol] : undefined))
    .filter((id): id is string => !!id)
}

/**
 * Whole basis points for the legs: each sleeve's weight split equally between its legs, no leg
 * above `legCap` (the excess goes to the legs still under it), summing to exactly 10000.
 * Null when the cap cannot be met (fewer than `minLegs` legs, or an empty sleeve).
 */
export function hybridWeights(sleeves: { weightBps: number; legs: number }[]): number[][] | null {
  const total = sleeves.reduce((a, s) => a + s.legs, 0)
  if (total < HYBRID_RULES.minLegs || sleeves.some(s => s.legs === 0)) return null
  const cap = HYBRID_RULES.legCap * 10_000
  const sum = sleeves.reduce((a, s) => a + s.weightBps, 0)
  let w = sleeves.flatMap(s => Array.from({ length: s.legs }, () => ((s.weightBps / sum) * 10_000) / s.legs))
  for (let pass = 0; pass < 8; pass++) {
    const over = w.reduce((a, x) => a + Math.max(0, x - cap), 0)
    if (over < 1e-9) break
    const room = w.reduce((a, x) => a + (x < cap ? x : 0), 0)
    w = w.map(x => (x >= cap ? cap : x + (over * x) / room))
  }
  const out = w.map(x => Math.floor(x))
  // Rounding dust goes to the first legs that stay under the cap.
  let diff = 10_000 - out.reduce((a, b) => a + b, 0)
  for (let i = 0; diff > 0 && i < out.length * 2; i++) {
    const k = i % out.length
    if (out[k] < cap) { out[k]++; diff-- }
  }
  let i = 0
  return sleeves.map(s => out.slice(i, (i += s.legs)))
}

const mean = (xs: (number | null)[]): number | null => {
  const k = xs.filter((x): x is number => x !== null)
  return k.length ? k.reduce((a, b) => a + b, 0) / k.length : null
}

/** A sleeve as an index: the mean of its legs' prices, each scaled to 100 at the start. */
export function sleeveIndex(series: (number[] | undefined)[]): number[] {
  const ok = series.filter((s): s is number[] => !!s && s.length >= 2 && s[0] > 0)
  if (ok.length === 0 || ok.length !== series.length) return []
  const n = Math.min(...ok.map(s => s.length))
  return Array.from({ length: n }, (_, d) => Math.round((ok.reduce((a, s) => a + (s[s.length - n + d] / s[s.length - n]) * 100, 0) / ok.length) * 100) / 100)
}

/** Stocks minus tokens, in points. */
export const narrativeGap = (stock: number | null, crypto: number | null): number | null => (stock === null || crypto === null ? null : stock - crypto)

export function buildHybridPot(def: HybridPotDef, raw: HybridRaw): HybridPot {
  const rows = new Map(raw.markets.map(m => [m.id, m]))
  const used = new Set<string>()
  const perSleeve = Math.floor(Math.min(def.maxLegs, HYBRID_RULES.maxLegs) / def.sleeves.length)
  const picked = def.sleeves.map(sleeve => {
    const ids = sleeveCandidates(sleeve, raw)
      .filter(id => !blocked.has(id) && !used.has(id) && rows.has(id) && (num(rows.get(id)!.market_cap) ?? 0) > 0)
      .filter(id => passesGate(raw.onchain[raw.addresses[id]]))
      .sort((a, b) => raw.onchain[raw.addresses[b]].reserveUsd - raw.onchain[raw.addresses[a]].reserveUsd)
      .slice(0, perSleeve)
    ids.forEach(id => used.add(id))
    return ids
  })
  const base = { id: def.id, kind: 'hybrid' as const, name: def.name, color: def.color, blurb: def.blurb }
  const weights = hybridWeights(def.sleeves.map((s, i) => ({ weightBps: s.weightBps, legs: picked[i].length })))
  if (!weights) {
    return {
      ...base, status: 'nodata', reason: `Fewer than ${HYBRID_RULES.minLegs} assets of this theme have enough liquidity on Solana right now.`,
      legs: [], marketCapUsd: 0, reserveUsd: 0, change7d: null, change14d: null, sleeveChange7d: { stock: null, crypto: null }, narrativeGap: null,
      stage: 1, stageName: STAGES[0].name, condition: 'healthy', history: { stock: [], crypto: [] },
    }
  }
  const pct = (v: number | null | undefined) => (num(v) === null ? null : (v as number) / 100)
  const legs: HybridLeg[] = def.sleeves.flatMap((sleeve, si) =>
    picked[si].map((id, li) => {
      const r = rows.get(id)!
      const address = raw.addresses[id]
      const o = raw.onchain[address]
      return {
        id, symbol: (r.symbol ?? '').toUpperCase(), name: r.name ?? id, image: r.image ?? null,
        isStock: sleeve.kind === 'stock', issuer: sleeve.kind === 'stock' ? XSTOCK_ISSUER : null, address,
        priceUsd: num(r.current_price), marketCapUsd: num(r.market_cap) ?? 0,
        change7d: pct(r.price_change_percentage_7d_in_currency), change14d: pct(r.price_change_percentage_14d_in_currency),
        weightBps: weights[si][li], reserveUsd: o.reserveUsd, volume24hSolanaUsd: o.volume24hUsd,
      }
    }),
  )
  const weighted = (f: 'change7d' | 'change14d') => (legs.every(l => l[f] !== null) ? legs.reduce((a, l) => a + (l.weightBps / 10_000) * (l[f] as number), 0) : null)
  const change7d = weighted('change7d')
  const change14d = weighted('change14d')
  const stock = mean(legs.filter(l => l.isStock).map(l => l.change7d))
  const crypto = mean(legs.filter(l => !l.isStock).map(l => l.change7d))
  const marketCapUsd = legs.reduce((a, l) => a + l.marketCapUsd, 0)
  // Size over time: today's market caps moved back along each leg's price (constant supply).
  const hist = raw.history ?? {}
  const n = Math.min(...legs.map(l => hist[l.id]?.length ?? 0))
  const daily = n >= 2 ? Array.from({ length: n }, (_, d) => legs.reduce((a, l) => { const s = hist[l.id]; return a + (l.marketCapUsd * s[s.length - n + d]) / s[s.length - 1] }, 0)) : []
  const stage = daily.length ? stageWithHysteresis(daily) : rawStage(marketCapUsd)
  const { condition, reason } = conditionFor(change7d, change14d)
  return {
    ...base, status: 'ok', reason, legs, marketCapUsd, reserveUsd: legs.reduce((a, l) => a + l.reserveUsd, 0), change7d, change14d,
    sleeveChange7d: { stock, crypto }, narrativeGap: narrativeGap(stock, crypto), stage, stageName: STAGES[stage - 1].name, condition,
    history: { stock: sleeveIndex(legs.filter(l => l.isStock).map(l => hist[l.id])), crypto: sleeveIndex(legs.filter(l => !l.isStock).map(l => hist[l.id])) },
  }
}

export const buildHybridPots = (raw: HybridRaw, defs: HybridPotDef[] = HYBRID_POTS): HybridPot[] => defs.map(d => buildHybridPot(d, raw))

/** Coin ids that end up as legs: the ones whose price history is worth loading. */
export const hybridLegIds = (raw: HybridRaw, defs: HybridPotDef[] = HYBRID_POTS): string[] => [...new Set(buildHybridPots({ ...raw, history: {} }, defs).flatMap(p => p.legs.map(l => l.id)))]

/** Every coin id the definitions name directly (category sleeves add theirs at load time). */
export function hybridFixedIds(defs: HybridPotDef[] = HYBRID_POTS): string[] {
  const out = new Set<string>(Object.values(TREASURY_XSTOCK))
  for (const d of defs) for (const s of d.sleeves) if ('ids' in s.source) s.source.ids.forEach(id => out.add(id))
  return [...out]
}

export function hybridCategories(defs: HybridPotDef[] = HYBRID_POTS): string[] {
  const out = new Set<string>()
  for (const d of defs) for (const s of d.sleeves) if ('category' in s.source) (Array.isArray(s.source.category) ? s.source.category : [s.source.category]).forEach(c => out.add(c))
  return [...out]
}
