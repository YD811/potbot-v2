import { POTS, RULES, STAGES, TREASURY_POT, type PotDef } from './config'
import { conditionFor, dailyPotSeries, stageProgress, stageWithHysteresis, weightedChange } from './state'
import type { GardenPot, GardenToken, GardenTreasury } from './types'

/** Shape of one /coins/markets row we rely on (all optional: CoinGecko fields are nullable). */
export type MarketRow = {
  id?: string
  symbol?: string
  name?: string
  image?: string
  current_price?: number | null
  market_cap?: number | null
  total_volume?: number | null
  price_change_percentage_24h?: number | null
  price_change_percentage_7d_in_currency?: number | null
  price_change_percentage_14d_in_currency?: number | null
  price_change_percentage_30d_in_currency?: number | null
  sparkline_in_7d?: { price?: number[] } | null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function toToken(r: MarketRow): GardenToken | null {
  const mcap = num(r.market_cap)
  if (!r.id || mcap === null) return null
  const p7 = num(r.price_change_percentage_7d_in_currency)
  const p14 = num(r.price_change_percentage_14d_in_currency)
  const p30 = num(r.price_change_percentage_30d_in_currency)
  return {
    id: r.id,
    symbol: (r.symbol ?? '').toUpperCase(),
    name: r.name ?? r.id,
    image: r.image ?? null,
    priceUsd: num(r.current_price),
    marketCapUsd: mcap,
    volume24hUsd: num(r.total_volume) ?? 0,
    change24h: num(r.price_change_percentage_24h) === null ? null : (num(r.price_change_percentage_24h) as number) / 100,
    // Market cap change approximated by price change (constant supply over the window).
    change7d: p7 === null ? null : p7 / 100,
    change14d: p14 === null ? null : p14 / 100,
    change30d: p30 === null ? null : p30 / 100,
  }
}

/**
 * Builds every Pot from Solana ecosystem market rows and each Pot's category membership.
 * A token joins the first Pot (in POTS order) whose category lists it; stablecoins are excluded.
 */
export function buildPots(
  solanaRows: MarketRow[],
  categoryIds: Map<string, Set<string>>,
  resolved: Map<string, string | null>,
  excluded: Set<string>,
  nativeOnly: Set<string> | null = null,
): GardenPot[] {
  const byId = new Map<string, MarketRow>()
  for (const r of solanaRows) if (r.id && !byId.has(r.id)) byId.set(r.id, r)
  const taken = new Set<string>()
  return POTS.map(def => {
    const cat = resolved.get(def.id) ?? null
    const ids = cat ? categoryIds.get(cat) ?? new Set<string>() : new Set<string>()
    const rows = [...ids]
      .filter(id => !taken.has(id) && !excluded.has(id) && byId.has(id) && (!nativeOnly || nativeOnly.has(id)))
      .map(id => byId.get(id)!)
      .filter(r => (num(r.market_cap) ?? 0) >= RULES.minMarketCapUsd && (num(r.total_volume) ?? 0) >= RULES.minVolumeUsd)
      .sort((a, b) => (num(b.market_cap) ?? 0) - (num(a.market_cap) ?? 0))
      .slice(0, RULES.membersPerPot)
    rows.forEach(r => taken.add(r.id!))
    return potFrom(def, cat, rows)
  })
}

export function potFrom(def: PotDef, category: string | null, rows: MarketRow[]): GardenPot {
  const members = rows.map(toToken).filter((t): t is GardenToken => t !== null)
  const base = { id: def.id, label: def.label, name: def.name, color: def.color, blurb: def.blurb, category }
  if (members.length < RULES.minMembers) {
    return {
      ...base, status: 'nodata', members, marketCapUsd: members.reduce((a, t) => a + t.marketCapUsd, 0),
      change7d: null, change14d: null, stage: 1, stageName: STAGES[0].name, progress: 0,
      condition: 'healthy', reason: `Fewer than ${RULES.minMembers} Solana tokens pass the filters for this narrative.`, daily: [],
    }
  }
  const mcaps = members.map(t => t.marketCapUsd)
  const marketCapUsd = mcaps.reduce((a, b) => a + b, 0)
  const change7d = weightedChange(mcaps, members.map(t => t.change7d))
  const change14d = weightedChange(mcaps, members.map(t => t.change14d))
  const daily = dailyPotSeries(rows.map(r => ({ marketCapUsd: num(r.market_cap) ?? 0, sparkline: r.sparkline_in_7d?.price ?? null })))
  const stage = stageWithHysteresis(daily)
  const { condition, reason } = conditionFor(change7d, change14d)
  return {
    ...base, status: 'ok', members, marketCapUsd, change7d, change14d, stage, stageName: STAGES[stage - 1].name,
    progress: stageProgress(stage, marketCapUsd), condition, reason, daily,
  }
}

/** Ids whose primary platform on CoinGecko (first key of `platforms`) is Solana: Solana-native tokens, not bridged copies of other chains' tokens. */
export function solanaNativeIds(list: { id?: string; platforms?: Record<string, unknown> | null }[]): Set<string> {
  const out = new Set<string>()
  for (const c of list) {
    if (!c.id || !c.platforms) continue
    const first = Object.keys(c.platforms)[0]
    if (first === 'solana') out.add(c.id)
  }
  return out
}

export type TreasuryRaw = {
  total_holdings?: number
  total_value_usd?: number
  companies?: { name?: string; total_holdings?: number }[]
}

/** Treasury Pot: sized by the USD value of SOL held by public companies; condition follows that value (holdings assumed constant over 7/14 days). */
export function buildTreasury(raw: TreasuryRaw, solRow: MarketRow | undefined): GardenTreasury | null {
  const holdings = num(raw.total_holdings)
  const value = num(raw.total_value_usd)
  if (holdings === null || value === null) return null
  const sol = solRow ? toToken(solRow) : null
  const { condition, reason } = conditionFor(sol?.change7d ?? null, sol?.change14d ?? null)
  const stage = stageWithHysteresis([value])
  const companies = (raw.companies ?? []).filter(c => typeof c.name === 'string')
  return {
    ...TREASURY_POT,
    holdingsSol: holdings,
    valueUsd: value,
    companies: companies.length,
    top: companies.slice(0, 5).map(c => ({ name: c.name!, holdingsSol: num(c.total_holdings) ?? 0 })),
    stage,
    stageName: STAGES[stage - 1].name,
    condition,
    reason: reason.replace('Market cap', 'Value of holdings'),
  }
}

/** Short weekly note written only from the numbers above. */
export function gardenNote(pots: GardenPot[]): string[] {
  const live = pots.filter(p => p.status === 'ok' && p.change7d !== null)
  if (live.length === 0) return []
  const pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
  const sorted = [...live].sort((a, b) => (b.change7d as number) - (a.change7d as number))
  const best = sorted[0]
  const worst = sorted[sorted.length - 1]
  const out = [`${best.name} leads the garden this week at ${pct(best.change7d as number)} in market cap.`]
  if (worst !== best) out.push(`${worst.name} is weakest at ${pct(worst.change7d as number)}.`)
  const by = (c: string) => live.filter(p => p.condition === c).map(p => p.name)
  const frozen = by('frozen')
  if (frozen.length) out.push(`Frozen (no growth in 14 days): ${frozen.join(', ')}.`)
  const wilting = by('wilting')
  if (wilting.length) out.push(`Wilting: ${wilting.join(', ')}.`)
  const rising = by('rising')
  if (rising.length) out.push(`Rising fast: ${rising.join(', ')}.`)
  return out
}
