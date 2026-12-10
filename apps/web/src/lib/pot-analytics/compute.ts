/**
 * Pure math for pot analytics. No I/O, so the API route, the page and the tests share it.
 *
 * Model: between deposits, exits and rebalances, one index token stands for a fixed amount of
 * every leg (`unitsPerShare`) plus a fixed amount of USDC (`cashPerShare`). Valuing that bundle
 * at historical prices shows how the CURRENT basket moved. It is not the recorded NAV history:
 * the UI labels it that way.
 */
import type { AnalyticsLeg, Contribution, PricePoint, WindowResult, Window } from './types'

/** Leg data starting this long after the asked time still counts (hourly series, stock gaps). */
export const START_TOLERANCE_S = 3 * 3600

export const ENTRY_FEE_BPS = 30
export const EXIT_FEE_BPS = 50
export const CONVERSION_FEE_BPS = 10

/** Last price at or before `t`. Null if the series starts after `t` (beyond the tolerance). */
export function priceAt(series: PricePoint[], t: number): number | null {
  if (series.length === 0) return null
  if (t < series[0][0]) return series[0][0] - t <= START_TOLERANCE_S ? series[0][1] : null
  let lo = 0
  let hi = series.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (series[mid][0] <= t) lo = mid
    else hi = mid - 1
  }
  return series[lo][1]
}

export function lastPrice(series: PricePoint[]): number | null {
  return series.length ? series[series.length - 1][1] : null
}

export function unitsPerShare(amount: number, supply: number): number {
  return supply > 0 ? amount / supply : 0
}

type LegLike = Pick<AnalyticsLeg, 'mint' | 'symbol' | 'unitsPerShare' | 'history'>

/**
 * Value of one index token's bundle over time, on the timestamps of the longest leg series.
 * A timestamp is kept only when every held leg has a price there.
 */
export function basketSeries(legs: LegLike[], cashPerShare: number): PricePoint[] {
  const held = legs.filter((l) => l.unitsPerShare > 0)
  if (held.length === 0) return []
  if (held.some((l) => l.history.length === 0)) return []
  const grid = held.reduce((a, b) => (b.history.length > a.history.length ? b : a)).history.map((p) => p[0])
  const out: PricePoint[] = []
  for (const t of grid) {
    let v = cashPerShare
    let ok = true
    for (const l of held) {
      const p = priceAt(l.history, t)
      if (p === null) {
        ok = false
        break
      }
      v += l.unitsPerShare * p
    }
    if (ok) out.push([t, v])
  }
  return out
}

/** Rebase a series to 100 at its first point (for one chart with SOL, USDC and the basket). */
export function rebase(series: PricePoint[], from?: number): PricePoint[] {
  const s = from === undefined ? series : series.filter((p) => p[0] >= from)
  if (s.length === 0 || s[0][1] <= 0) return []
  const base = s[0][1]
  return s.map(([t, v]) => [t, (v / base) * 100])
}

/**
 * How the basket moved over a window and which leg drove it. Contributions are in percentage
 * points and add up to the basket move exactly (cash contributes 0).
 */
export function windowResult(legs: LegLike[], cashPerShare: number, sol: PricePoint[], now: number, w: Window): WindowResult {
  const t0 = now - w.seconds
  let v0 = cashPerShare
  let partial = false
  const rows: { l: LegLike; p0: number; p1: number }[] = []
  for (const l of legs) {
    if (l.unitsPerShare <= 0) continue
    const p0 = priceAt(l.history, t0)
    const p1 = lastPrice(l.history)
    if (p0 === null || p1 === null || p0 <= 0) {
      partial = true
      continue
    }
    rows.push({ l, p0, p1 })
    v0 += l.unitsPerShare * p0
  }
  const contributions: Contribution[] = rows.map(({ l, p0, p1 }) => ({
    mint: l.mint,
    symbol: l.symbol,
    pp: v0 > 0 ? ((l.unitsPerShare * (p1 - p0)) / v0) * 100 : 0,
    changePct: (p1 / p0 - 1) * 100,
  }))
  const s0 = priceAt(sol, t0)
  const s1 = lastPrice(sol)
  return {
    key: w.key,
    basketPct: contributions.reduce((s, c) => s + c.pp, 0),
    solPct: s0 && s1 ? (s1 / s0 - 1) * 100 : null,
    contributions: contributions.sort((a, b) => Math.abs(b.pp) - Math.abs(a.pp)),
    partial,
  }
}

// ---------------------------------------------------------------------------
// Wallet position
// ---------------------------------------------------------------------------

/** One program event of this wallet. `usdc` is gross for deposits, received for exits. */
export interface LedgerEvent {
  t: number
  sig: string
  kind: 'deposit' | 'exit' | 'exitUsdc'
  usdc: number
  feeUsdc: number
  shares: number
}

export interface LookThroughRow {
  mint: string
  symbol: string
  amount: number
  valueUsd: number | null
  /** P&L of this leg on the shares still held since they were bought (current units, CoinGecko prices). */
  pnlUsd: number | null
}

export interface Position {
  events: number
  depositedUsd: number
  entryFeesUsd: number
  sharesNow: number
  costUsd: number
  avgEntryPrice: number | null
  indexPrice: number
  valueUsd: number
  unrealizedUsd: number
  unrealizedPct: number | null
  realizedUsd: number
  withdrawnUsd: number
  inKindExits: number
  totalPnlUsd: number
  /** What redeeming everything now would cost: exit fee stays in the Pot, conversion fee only on a USDC exit. */
  exitFeeNowUsd: number
  conversionFeeNowUsd: number
  /** The same USDC, on the same days, put into SOL and taken out in the same proportions. */
  solBenchmark: { valueUsd: number; realizedUsd: number; totalPnlUsd: number } | null
  lookThrough: LookThroughRow[]
}

export interface PositionInput {
  events: LedgerEvent[]
  indexPrice: number
  sol: PricePoint[]
  legs: (LegLike & { priceNow: number | null })[]
}

/**
 * Average-cost position from the wallet's own program events. In-kind exits hand the holder the
 * assets, so they remove shares and cost but realize nothing; exits to USDC realize the difference.
 */
export function computePosition({ events, indexPrice, sol, legs }: PositionInput): Position {
  const evs = [...events].sort((a, b) => a.t - b.t)
  let shares = 0
  let cost = 0
  let deposited = 0
  let fees = 0
  let realized = 0
  let withdrawn = 0
  let inKind = 0
  const solNow = lastPrice(sol)
  let solOk = solNow !== null
  let solUnits = 0
  let solCost = 0
  let solRealized = 0
  let lots: { t: number; shares: number }[] = []

  for (const e of evs) {
    if (e.kind === 'deposit') {
      shares += e.shares
      cost += e.usdc
      deposited += e.usdc
      fees += e.feeUsdc
      lots.push({ t: e.t, shares: e.shares })
      const sp = priceAt(sol, e.t)
      if (sp === null || sp <= 0) solOk = false
      else {
        solUnits += e.usdc / sp
        solCost += e.usdc
      }
      continue
    }
    const frac = shares > 0 ? Math.min(1, e.shares / shares) : 0
    const costOut = cost * frac
    shares = Math.max(0, shares - e.shares)
    cost = Math.max(0, cost - costOut)
    lots = lots.map((l) => ({ ...l, shares: l.shares * (1 - frac) }))
    const solOut = solUnits * frac
    const solCostOut = solCost * frac
    solUnits -= solOut
    solCost -= solCostOut
    if (e.kind === 'exitUsdc') {
      withdrawn += e.usdc
      realized += e.usdc - costOut
      const sp = priceAt(sol, e.t)
      if (sp === null) solOk = false
      else solRealized += solOut * sp - solCostOut
    } else {
      inKind += 1
    }
  }

  const value = shares * indexPrice
  const unrealized = value - cost
  const exitFee = value * (EXIT_FEE_BPS / 10_000)
  const lookThrough: LookThroughRow[] = legs.map((l) => {
    const amount = shares * l.unitsPerShare
    const pNow = lastPrice(l.history)
    let pnl: number | null = 0
    for (const lot of lots) {
      const p0 = priceAt(l.history, lot.t)
      if (p0 === null || pNow === null) {
        pnl = null
        break
      }
      pnl += lot.shares * l.unitsPerShare * (pNow - p0)
    }
    if (lots.length === 0) pnl = null
    return { mint: l.mint, symbol: l.symbol, amount, valueUsd: l.priceNow !== null ? amount * l.priceNow : null, pnlUsd: pnl }
  })

  const solValue = solOk && solNow !== null ? solUnits * solNow : null
  return {
    events: evs.length,
    depositedUsd: deposited,
    entryFeesUsd: fees,
    sharesNow: shares,
    costUsd: cost,
    avgEntryPrice: shares > 0 ? cost / shares : null,
    indexPrice,
    valueUsd: value,
    unrealizedUsd: unrealized,
    unrealizedPct: cost > 0 ? (unrealized / cost) * 100 : null,
    realizedUsd: realized,
    withdrawnUsd: withdrawn,
    inKindExits: inKind,
    totalPnlUsd: unrealized + realized,
    exitFeeNowUsd: exitFee,
    conversionFeeNowUsd: (value - exitFee) * (CONVERSION_FEE_BPS / 10_000),
    solBenchmark: solValue === null || evs.length === 0 ? null : { valueUsd: solValue, realizedUsd: solRealized, totalPnlUsd: solValue - solCost + solRealized },
    lookThrough,
  }
}
