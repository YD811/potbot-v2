import { RULES, SEASON_RULES, type Condition, type Season } from '@/lib/garden/config'

/**
 * POTfolio weather: the Solana Garden's plant mood and season, applied to any POTfolio.
 * Inputs are each leg's real 7d / 30d price change (percent, as CoinGecko sends it) and the
 * POTfolio's target weight. Pure: shared by the API route and the tests.
 *
 *   rising   7d ≥ +15%            (Garden rule)
 *   wilting  7d ≤ −10%            (Garden rule)
 *   frozen   |30d| < 5% and |7d| < 5%   (the Garden uses 14d; /coins/markets has 7d and 30d)
 *   healthy  anything else
 *   season   30d trend × 7d momentum, turn at ±2% (Garden rule)
 */
export interface PotWeather {
  condition: Condition
  season: Season
  change7d: number
  change30d: number | null
  /** Share of the POTfolio's weight that had CoinGecko data, 0..1. */
  coverage: number
  reason: string
}

const pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

export function potWeather(legs: { weight: number; change7d: number | null; change30d: number | null }[]): PotWeather | null {
  const with7 = legs.filter((l) => l.change7d !== null && Number.isFinite(l.change7d) && l.weight > 0)
  const w7 = with7.reduce((a, l) => a + l.weight, 0)
  const total = legs.reduce((a, l) => a + Math.max(0, l.weight), 0)
  if (w7 <= 0 || total <= 0 || w7 / total < 0.5) return null
  const change7d = with7.reduce((a, l) => a + l.weight * (l.change7d as number), 0) / w7 / 100
  const with30 = with7.filter((l) => l.change30d !== null && Number.isFinite(l.change30d))
  const w30 = with30.reduce((a, l) => a + l.weight, 0)
  const change30d = w30 > 0 ? with30.reduce((a, l) => a + l.weight * (l.change30d as number), 0) / w30 / 100 : null

  let condition: Condition = 'healthy'
  let reason = `Assets inside ${pct(change7d)} this week${change30d !== null ? `, ${pct(change30d)} this month` : ''}.`
  if (change7d <= RULES.wiltingAt7d) {
    condition = 'wilting'
    reason = `Assets inside ${pct(change7d)} this week. The market, not you: the POTfolio still holds the same assets.`
  } else if (change7d >= RULES.risingAt7d) {
    condition = 'rising'
    reason = `Assets inside ${pct(change7d)} this week.`
  } else if (change30d !== null && Math.abs(change30d) < RULES.frozenBand14d && Math.abs(change7d) < RULES.frozenBand14d) {
    condition = 'frozen'
    reason = `Assets inside ${pct(change30d)} this month: barely moving.`
  }
  const trend = change30d ?? change7d
  const season: Season = trend >= 0 ? (change7d <= -SEASON_RULES.momentumTurn ? 'autumn' : 'summer') : change7d >= SEASON_RULES.momentumTurn ? 'spring' : 'winter'
  return { condition, season, change7d, change30d, coverage: w7 / total, reason }
}

export const CONDITION_LABEL: Record<Condition, string> = {
  rising: 'Rising',
  healthy: 'Healthy',
  frozen: 'Frozen',
  wilting: 'Wilting',
}
