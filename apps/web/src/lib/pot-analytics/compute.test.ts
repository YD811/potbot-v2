// Run: npx tsx --test src/lib/pot-analytics/compute.test.ts (from apps/web)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { basketSeries, computePosition, priceAt, rebase, windowResult, START_TOLERANCE_S } from './compute'
import type { PricePoint } from './types'

const H = 3600
const D = 86_400
const NOW = 100 * D
const flat = (p: number, from = NOW - 90 * D, to = NOW): PricePoint[] => {
  const out: PricePoint[] = []
  for (let t = from; t <= to; t += H) out.push([t, p])
  return out
}
const ramp = (p0: number, p1: number, from = NOW - 90 * D, to = NOW): PricePoint[] => {
  const out: PricePoint[] = []
  for (let t = from; t <= to; t += H) out.push([t, p0 + ((p1 - p0) * (t - from)) / (to - from)])
  return out
}

test('priceAt takes the last point at or before t, null before the series', () => {
  const s: PricePoint[] = [[10, 1], [20, 2], [30, 3]]
  assert.equal(priceAt(s, 25), 2)
  assert.equal(priceAt(s, 30), 3)
  assert.equal(priceAt(s, 999), 3)
  assert.equal(priceAt(s, 10 - START_TOLERANCE_S), 1)
  assert.equal(priceAt(s, 9 - START_TOLERANCE_S), null)
  assert.equal(priceAt([], 5), null)
})

test('contributions add up to the basket move and cash dilutes it', () => {
  // 1 share = 0.5 SOL + 0.001 BTC + $10 cash
  const sol = ramp(100, 150, NOW - 90 * D, NOW)
  const legs = [
    { mint: 's', symbol: 'SOL', unitsPerShare: 0.5, history: sol },
    { mint: 'b', symbol: 'BTC', unitsPerShare: 0.001, history: flat(50_000) },
  ]
  const w = windowResult(legs, 10, sol, NOW, { key: '90d', seconds: 90 * D })
  // start: 50 + 50 + 10 = 110, end: 75 + 50 + 10 = 135
  assert.ok(Math.abs(w.basketPct - (25 / 110) * 100) < 1e-9)
  const sum = w.contributions.reduce((s, c) => s + c.pp, 0)
  assert.ok(Math.abs(sum - w.basketPct) < 1e-9)
  assert.equal(w.contributions[0].symbol, 'SOL')
  assert.ok(Math.abs(w.contributions[0].changePct - 50) < 1e-9)
  assert.equal(w.contributions[1].pp, 0)
  assert.ok(Math.abs((w.solPct ?? 0) - 50) < 1e-9)
  assert.equal(w.partial, false)
})

test('a leg without history marks the window partial instead of inventing a price', () => {
  const legs = [
    { mint: 's', symbol: 'SOL', unitsPerShare: 1, history: flat(100) },
    { mint: 'x', symbol: 'TSLAX', unitsPerShare: 1, history: [] as PricePoint[] },
  ]
  const w = windowResult(legs, 0, [], NOW, { key: '7d', seconds: 7 * D })
  assert.equal(w.partial, true)
  assert.equal(w.contributions.length, 1)
  assert.equal(w.solPct, null)
  assert.deepEqual(basketSeries(legs, 0), [])
})

test('basket series values the bundle on every timestamp and rebases to 100', () => {
  const legs = [{ mint: 's', symbol: 'SOL', unitsPerShare: 2, history: [[0, 10], [H, 20]] as PricePoint[] }]
  const s = basketSeries(legs, 5)
  assert.deepEqual(s, [[0, 25], [H, 45]])
  assert.deepEqual(rebase(s), [[0, 100], [H, 180]])
})

test('position: average cost, realized only on USDC exits, fees counted', () => {
  const sol = flat(100)
  const events = [
    { t: NOW - 10 * D, sig: 'a', kind: 'deposit' as const, usdc: 100, feeUsdc: 0.3, shares: 99.7 },
    { t: NOW - 5 * D, sig: 'b', kind: 'deposit' as const, usdc: 100, feeUsdc: 0.3, shares: 49.85 },
    // sells a third of the shares for 60 USDC
    { t: NOW - 2 * D, sig: 'c', kind: 'exitUsdc' as const, usdc: 60, feeUsdc: 0.06, shares: (99.7 + 49.85) / 3 },
  ]
  const p = computePosition({ events, indexPrice: 1.5, sol, legs: [] })
  assert.equal(p.depositedUsd, 200)
  assert.ok(Math.abs(p.entryFeesUsd - 0.6) < 1e-9)
  const sharesLeft = ((99.7 + 49.85) * 2) / 3
  assert.ok(Math.abs(p.sharesNow - sharesLeft) < 1e-9)
  assert.ok(Math.abs(p.costUsd - 200 * (2 / 3)) < 1e-9)
  assert.ok(Math.abs(p.realizedUsd - (60 - 200 / 3)) < 1e-9)
  assert.ok(Math.abs(p.valueUsd - sharesLeft * 1.5) < 1e-9)
  assert.ok(Math.abs(p.totalPnlUsd - (p.valueUsd - p.costUsd + p.realizedUsd)) < 1e-9)
  // flat SOL: the benchmark makes exactly 0
  assert.ok(p.solBenchmark && Math.abs(p.solBenchmark.totalPnlUsd) < 1e-9)
  assert.ok(Math.abs(p.exitFeeNowUsd - p.valueUsd * 0.005) < 1e-9)
})

test('position: in-kind exit removes cost without realizing', () => {
  const events = [
    { t: NOW - 3 * D, sig: 'a', kind: 'deposit' as const, usdc: 100, feeUsdc: 0.3, shares: 100 },
    { t: NOW - D, sig: 'b', kind: 'exit' as const, usdc: 0.5, feeUsdc: 0, shares: 50 },
  ]
  const p = computePosition({ events, indexPrice: 1, sol: [], legs: [] })
  assert.equal(p.realizedUsd, 0)
  assert.equal(p.inKindExits, 1)
  assert.equal(p.costUsd, 50)
  assert.equal(p.sharesNow, 50)
  assert.equal(p.solBenchmark, null) // no SOL history: no benchmark rather than a guess
})

test('look-through: per-leg amount and P&L on shares still held', () => {
  const solHist = ramp(100, 200, NOW - 10 * D, NOW)
  const events = [{ t: NOW - 10 * D, sig: 'a', kind: 'deposit' as const, usdc: 100, feeUsdc: 0.3, shares: 10 }]
  const p = computePosition({
    events,
    indexPrice: 1,
    sol: solHist,
    legs: [{ mint: 's', symbol: 'SOL', unitsPerShare: 0.05, history: solHist, priceNow: 200 }],
  })
  const row = p.lookThrough[0]
  assert.ok(Math.abs(row.amount - 0.5) < 1e-12)
  assert.ok(Math.abs((row.valueUsd ?? 0) - 100) < 1e-9)
  assert.ok(Math.abs((row.pnlUsd ?? 0) - 50) < 1e-9)
  // 100 USDC in SOL at 100 → 1 SOL → $200
  assert.ok(p.solBenchmark && Math.abs(p.solBenchmark.valueUsd - 200) < 1e-9)
})
