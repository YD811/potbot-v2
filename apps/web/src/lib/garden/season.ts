import { SEASON_RULES, type Season } from './config'
import { weightedChange as cappedWeightedChange } from './state'
import type { GardenClimate, GardenPot, GardenToken } from './types'

export type SeasonRow = { marketCapUsd: number; change7d: number | null; change30d?: number | null }

/**
 * Season from two numbers: the trend over the month and the momentum over the week.
 * Up over the month: summer, or autumn once the week turns down by `momentumTurn` or more.
 * Down over the month: winter, or spring once the week turns up by `momentumTurn` or more.
 * A season describes past prices. It is not a forecast.
 */
export function classifySeason(trend30d: number, momentum7d: number): Season {
  if (trend30d >= 0) return momentum7d <= -SEASON_RULES.momentumTurn ? 'autumn' : 'summer'
  return momentum7d >= SEASON_RULES.momentumTurn ? 'spring' : 'winter'
}

/** Market cap weighted change of a set of tokens, no token above `tokenWeightCap` (the Pot rule, reused). Null without data. */
export function weightedChange(rows: SeasonRow[], field: 'change7d' | 'change30d'): number | null {
  if (rows.length === 0) return null
  return cappedWeightedChange(rows.map(r => r.marketCapUsd), rows.map(r => r[field] ?? null))
}

/** A sector against Solana over the week: inside `relStrengthBand` it moves with Solana. */
export function relativeStrength(sector7d: number, solana7d: number): 'ahead' | 'with' | 'behind' {
  const d = sector7d - solana7d
  if (d > SEASON_RULES.relStrengthBand) return 'ahead'
  if (d < -SEASON_RULES.relStrengthBand) return 'behind'
  return 'with'
}

/** How many tokens are up over the week. Tokens without a 7d change are not counted at all. */
export function breadth(rows: { change7d: number | null }[]): { up: number; total: number } {
  const known = rows.filter(r => r.change7d !== null && Number.isFinite(r.change7d))
  return { up: known.filter(r => (r.change7d as number) > 0).length, total: known.length }
}

/** Change of a daily series over `days`, from the point closest to `days` before the last one. Null when the series is too short. */
export function seriesChange(series: [number, number][], days: number, nowValue?: number | null): number | null {
  const pts = series.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > 0).sort((a, b) => a[0] - b[0])
  if (pts.length < 2) return null
  const last = pts[pts.length - 1]
  const target = last[0] - days * 86_400_000
  // The series must reach back far enough: half a day of slack for the daily grid.
  if (pts[0][0] > target + 43_200_000) return null
  const ref = pts.reduce((best, p) => (Math.abs(p[0] - target) < Math.abs(best[0] - target) ? p : best), pts[0])
  const now = nowValue && Number.isFinite(nowValue) && nowValue > 0 ? nowValue : last[1]
  return now / ref[1] - 1
}

export type MarketInput = { trend30d: number | null; momentum7d: number | null; fearGreed: { value: number; sentiment: string } | null }

/**
 * Climate of the garden: the whole crypto market, Solana (every token the garden loaded, each counted
 * once), and each sector Pot. Returns null when Solana itself has no 30d or 7d data.
 */
export function buildClimate(pots: Pick<GardenPot, 'id' | 'status' | 'members'>[], market: MarketInput): GardenClimate | null {
  const seen = new Map<string, GardenToken>()
  for (const p of pots) for (const m of p.members) if (!seen.has(m.id)) seen.set(m.id, m)
  const all = [...seen.values()]
  const trend30d = weightedChange(all, 'change30d')
  const momentum7d = weightedChange(all, 'change7d')
  if (trend30d === null || momentum7d === null) return null
  const sectors: GardenClimate['sectors'] = {}
  for (const p of pots) {
    const t = p.status === 'ok' ? weightedChange(p.members, 'change30d') : null
    const m = p.status === 'ok' ? weightedChange(p.members, 'change7d') : null
    sectors[p.id] = {
      season: t !== null && m !== null ? classifySeason(t, m) : null,
      trend30d: t,
      momentum7d: m,
      vsSolana: m !== null ? relativeStrength(m, momentum7d) : null,
    }
  }
  return {
    market: {
      season: market.trend30d !== null && market.momentum7d !== null ? classifySeason(market.trend30d, market.momentum7d) : null,
      trend30d: market.trend30d,
      momentum7d: market.momentum7d,
      fearGreed: market.fearGreed,
    },
    solana: { season: classifySeason(trend30d, momentum7d), trend30d, momentum7d, breadth: breadth(all) },
    sectors,
  }
}
