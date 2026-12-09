import { memberWeights } from './state'
import type { GardenPot, GardenToken } from './types'

/**
 * Why a sector Pot is where it is, from the numbers it already carries (no extra data, nothing guessed):
 * which token moved the Pot most over 7 days (weight × change), how many tokens were up, and how much
 * of the Pot traded in the last 24 hours.
 */
export type PotInsight = {
  /** Token that contributed most to the 7-day move, in the direction of the move. */
  driver: { symbol: string; name: string; change7d: number; weight: number; /** Its share of the whole Pot move, 0 to 1 (can exceed 1 when others moved the other way). */ share: number } | null
  /** Best and worst token over 7 days. */
  best: { symbol: string; change7d: number } | null
  worst: { symbol: string; change7d: number } | null
  /** Tokens up over 7 days, of those with a 7-day change. */
  breadth: { up: number; total: number }
  /** 24h volume as a share of market cap (all tokens of the Pot). */
  turnover24h: number | null
  /** One plain-English sentence. */
  text: string
}

const signed = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

export function potInsight(pot: Pick<GardenPot, 'members' | 'change7d' | 'status'>): PotInsight {
  const members = pot.members
  const w = memberWeights(members)
  const rows = members
    .map((t: GardenToken, i) => ({ t, w: w[i] }))
    .filter((r): r is { t: GardenToken & { change7d: number }; w: number } => r.t.change7d !== null && Number.isFinite(r.t.change7d))
  const total = rows.reduce((a, r) => a + r.w * r.t.change7d, 0)
  const move = pot.change7d ?? total
  const down = move < 0
  let driver: PotInsight['driver'] = null
  if (rows.length) {
    const pick = [...rows].sort((a, b) => (down ? a.w * a.t.change7d - b.w * b.t.change7d : b.w * b.t.change7d - a.w * a.t.change7d))[0]
    const c = pick.w * pick.t.change7d
    if ((down && c < 0) || (!down && c > 0)) {
      driver = { symbol: pick.t.symbol, name: pick.t.name, change7d: pick.t.change7d, weight: pick.w, share: total !== 0 ? c / total : 0 }
    }
  }
  const byChange = [...rows].sort((a, b) => b.t.change7d - a.t.change7d)
  const best = byChange[0] ? { symbol: byChange[0].t.symbol, change7d: byChange[0].t.change7d } : null
  const worst = byChange.length ? { symbol: byChange[byChange.length - 1].t.symbol, change7d: byChange[byChange.length - 1].t.change7d } : null
  const breadth = { up: rows.filter(r => r.t.change7d > 0).length, total: rows.length }
  const mcap = members.reduce((a, t) => a + (t.marketCapUsd || 0), 0)
  const vol = members.reduce((a, t) => a + (t.volume24hUsd || 0), 0)
  const turnover24h = mcap > 0 ? vol / mcap : null

  let text: string
  if (pot.status === 'nodata' || !rows.length) {
    text = 'Not enough tokens with market data to read this sector.'
  } else {
    const parts: string[] = []
    if (driver) parts.push(`${driver.symbol} ${signed(driver.change7d)} moved it most (${Math.round(driver.weight * 100)}% of the Pot)`)
    parts.push(`${breadth.up} of ${breadth.total} tokens up`)
    if (down && best && best.change7d > 0) parts.push(`best ${best.symbol} ${signed(best.change7d)}`)
    if (!down && worst && worst.change7d < 0) parts.push(`worst ${worst.symbol} ${signed(worst.change7d)}`)
    text = parts.join(' · ')
  }
  return { driver, best, worst, breadth, turnover24h, text }
}
