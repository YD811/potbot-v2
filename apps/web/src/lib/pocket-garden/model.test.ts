import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DAY_S,
  canWater,
  conditionFor,
  nextStage,
  plantArt,
  plantState,
  sanitizeCare,
  stageFor,
  wateringCalendar,
  wateredDays,
  type Watering,
} from './model'

const T0 = 20_000 * DAY_S // a UTC midnight
const w = (day: number, usdc = 5, hour = 12): Watering => ({ t: T0 + day * DAY_S + hour * 3600, usdc })

test('growth counts distinct days, not amount', () => {
  const big = [w(0, 100), w(0, 100, 18)]
  assert.equal(wateredDays(big).length, 1)
  assert.equal(stageFor(1), 1)
  assert.equal(stageFor(2), 1)
  assert.equal(stageFor(3), 2)
  assert.equal(stageFor(7), 3)
  assert.equal(stageFor(14), 4)
  assert.equal(stageFor(30), 5)
  assert.equal(stageFor(60), 6)
  assert.equal(stageFor(0), 0)
})

test('next stage progress', () => {
  assert.deepEqual(nextStage(0), { name: 'Planted', daysLeft: 1, progress: 0 })
  const n = nextStage(5)!
  assert.equal(n.name, 'Leafy')
  assert.equal(n.daysLeft, 2)
  assert.equal(nextStage(60), null)
})

test('condition: market first, then rest', () => {
  const base = { lastWaterT: T0, schedule: 'daily' as const, now: T0 + DAY_S }
  assert.equal(conditionFor({ ...base, costUsd: 100, valueUsd: 89 }), 'wilting')
  assert.equal(conditionFor({ ...base, costUsd: 100, valueUsd: 116 }), 'rising')
  assert.equal(conditionFor({ ...base, costUsd: 100, valueUsd: 101 }), 'healthy')
  // daily schedule: rest after more than 2 days without water
  assert.equal(conditionFor({ ...base, costUsd: 100, valueUsd: 101, now: T0 + 2 * DAY_S }), 'healthy')
  assert.equal(conditionFor({ ...base, costUsd: 100, valueUsd: 101, now: T0 + 2 * DAY_S + 1 }), 'resting')
  // weekly schedule: 14 days
  assert.equal(conditionFor({ ...base, schedule: 'weekly', costUsd: 100, valueUsd: 101, now: T0 + 10 * DAY_S }), 'healthy')
  assert.equal(conditionFor({ ...base, schedule: 'weekly', costUsd: 100, valueUsd: 101, now: T0 + 15 * DAY_S }), 'resting')
})

test('missing days never shrink the plant', () => {
  const ws = [w(0), w(1), w(2), w(3), w(4), w(5), w(6)]
  const fresh = plantState({ waterings: ws, harvests: [], costUsd: 35, valueUsd: 35, shares: 1, schedule: 'daily', now: T0 + 7 * DAY_S })
  const later = plantState({ waterings: ws, harvests: [], costUsd: 35, valueUsd: 35, shares: 1, schedule: 'daily', now: T0 + 90 * DAY_S })
  assert.equal(fresh.stage, 3)
  assert.equal(later.stage, 3)
  assert.equal(later.condition, 'resting')
  assert.equal(plantArt(later), '/garden-v1/stage-3-frozen.webp')
})

test('one watering per day', () => {
  const care = sanitizeCare({ canUsdc: 5, weeklyCapUsdc: 50 })
  const r = canWater([w(0)], care, T0 + 20 * 3600)
  assert.equal(r.ok, false)
  assert.equal(r.nextAt, T0 + DAY_S)
  assert.equal(canWater([w(0)], care, T0 + DAY_S + 60).ok, true)
})

test('weekly cap is rolling 7 days and never exceeded', () => {
  const care = sanitizeCare({ canUsdc: 10, weeklyCapUsdc: 25 })
  const ws = [w(0, 10), w(1, 10)]
  const r = canWater(ws, care, T0 + 2 * DAY_S + 3600)
  assert.equal(r.ok, false)
  assert.equal(r.leftThisWeek, 5)
  assert.equal(canWater(ws, care, T0 + 2 * DAY_S + 3600, 5).ok, true)
  // after the first watering leaves the window, room again
  assert.equal(canWater(ws, care, T0 + 7 * DAY_S + 13 * 3600).ok, true)
})

test('settings are clamped to app limits', () => {
  assert.deepEqual(sanitizeCare({ canUsdc: 1000, weeklyCapUsdc: 99999, schedule: 'weekly' }), { canUsdc: 100, weeklyCapUsdc: 500, schedule: 'weekly' })
  assert.deepEqual(sanitizeCare({ canUsdc: 0, weeklyCapUsdc: 0 }), { canUsdc: 1, weeklyCapUsdc: 1, schedule: 'daily' })
  assert.equal(canWater([], sanitizeCare({}), T0, 0.5).ok, false)
})

test('harvested plant is a trophy, not due', () => {
  const s = plantState({ waterings: [w(0)], harvests: [{ t: T0 + DAY_S, shares: 5, usdc: 5 }], costUsd: 0, valueUsd: 0, shares: 0, schedule: 'daily', now: T0 + 5 * DAY_S })
  assert.equal(s.harvested, true)
  assert.equal(s.due, false)
  assert.equal(s.condition, 'healthy')
})

test('seed art and calendar', () => {
  assert.equal(plantArt({ stage: 0, condition: 'healthy' }), '/garden-v1/state-nodata.webp')
  const cal = wateringCalendar([w(0), w(2)], T0 + 2 * DAY_S, 3)
  assert.deepEqual(cal.map((c) => c.watered), [true, false, true])
})
