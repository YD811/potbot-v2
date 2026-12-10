import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budget, canonicalJson, currentSlot, describeRule, isDue, nextSlot, validateRule, type RunRecord, type StrategyRule } from './strategy'
import { runChecks, weightedChange, type LegMarket } from './checks'
import { checkAnswer, classifyRequest, extractNumbers } from './guardrails'
import { parseStrategy } from './parse'

const POT = 'Pot6gaQTW8NeMckGDWg4MRGvMaq5QNYimj1xRwQKVka'
const rule = (o: Partial<StrategyRule> = {}): StrategyRule => ({
  version: 1,
  potMint: POT,
  amountUsdc: 25,
  cadence: 'weekly',
  weekday: 1,
  hourUtc: 14,
  totalCapUsdc: 300,
  conditions: [],
  ...o,
})

// ---------------------------------------------------------------- strategy
test('validateRule accepts a sane rule and rejects out-of-limit ones', () => {
  assert.equal(validateRule(rule()).ok, true)
  assert.equal(validateRule(rule({ amountUsdc: 0.5 })).ok, false)
  assert.equal(validateRule(rule({ amountUsdc: 501 })).ok, false)
  assert.equal(validateRule(rule({ totalCapUsdc: 10 })).ok, false)
  assert.equal(validateRule(rule({ totalCapUsdc: 9_999 })).ok, false)
  assert.equal(validateRule(rule({ weekday: 7 })).ok, false)
  assert.equal(validateRule(rule({ cadence: 'monthly', monthDay: 31 })).ok, false)
  assert.equal(validateRule(rule({ potMint: 'not-a-key' })).ok, false)
  assert.equal(validateRule(rule({ conditions: [{ kind: 'skip_if_pot_up', windowDays: 7, pct: -5 }] })).ok, false)
  assert.equal(validateRule({ ...rule(), cadence: 'hourly' }).ok, false)
})

test('weekly slots land on the chosen weekday and hour', () => {
  const r = rule()
  const wed = new Date('2026-12-09T10:00:00Z') // Wednesday
  assert.equal(currentSlot(r, wed).toISOString(), '2026-12-07T14:00:00.000Z') // Monday
  assert.equal(nextSlot(r, wed).toISOString(), '2026-12-14T14:00:00.000Z')
  const monEarly = new Date('2026-12-14T09:00:00Z')
  assert.equal(currentSlot(r, monEarly).toISOString(), '2026-12-07T14:00:00.000Z')
})

test('monthly and daily slots', () => {
  const m = rule({ cadence: 'monthly', weekday: undefined, monthDay: 15 })
  assert.equal(currentSlot(m, new Date('2026-12-09T00:00:00Z')).toISOString(), '2026-11-15T14:00:00.000Z')
  assert.equal(nextSlot(m, new Date('2026-12-09T00:00:00Z')).toISOString(), '2026-12-15T14:00:00.000Z')
  const d = rule({ cadence: 'daily', weekday: undefined, hourUtc: 8 })
  assert.equal(currentSlot(d, new Date('2026-12-09T07:00:00Z')).toISOString(), '2026-12-08T08:00:00.000Z')
})

test('isDue runs each slot once and never before the strategy existed', () => {
  const r = rule()
  const created = new Date('2026-12-01T00:00:00Z')
  const now = new Date('2026-12-07T15:00:00Z')
  assert.equal(isDue(r, [], now, created).due, true)
  const ran: RunRecord[] = [{ slot: '2026-12-07T14:00:00.000Z', status: 'failed', amountUsdc: 0, at: now.toISOString() }]
  assert.equal(isDue(r, ran, now, created).due, false) // failed slot is not retried
  assert.equal(isDue(r, [], now, new Date('2026-12-07T14:30:00Z')).due, false)
  assert.equal(isDue({ ...r, endsAt: '2026-12-01T00:00:00Z' }, [], now, created).due, false)
})

test('budget respects total and monthly caps and never rounds up a partial run', () => {
  const r = rule({ totalCapUsdc: 60, maxPerMonthUsdc: 50 })
  const runs: RunRecord[] = [
    { slot: '2026-12-01T14:00:00.000Z', status: 'executed', amountUsdc: 25, at: '' },
    { slot: '2026-12-07T14:00:00.000Z', status: 'skipped', amountUsdc: 0, at: '' },
  ]
  const b = budget(r, runs, new Date('2026-12-14T14:00:00Z'))
  assert.equal(b.allowedThisRun, 25)
  const b2 = budget(r, [...runs, { slot: '2026-12-14T14:00:00.000Z', status: 'executed', amountUsdc: 25, at: '' }], new Date('2026-12-21T14:00:00Z'))
  assert.equal(b2.remainingThisMonth, 0)
  assert.equal(b2.allowedThisRun, 0)
  const b3 = budget(rule({ totalCapUsdc: 25.5 }), [{ slot: '2026-11-01T14:00:00.000Z', status: 'executed', amountUsdc: 25, at: '' }], new Date('2026-12-21T14:00:00Z'))
  assert.equal(b3.allowedThisRun, 0) // 0.5 left is below the pot minimum
})

test('describeRule is factual and canonicalJson is stable', () => {
  const s = describeRule(rule({ maxPerMonthUsdc: 100, conditions: [{ kind: 'skip_if_pot_up', windowDays: 7, pct: 20 }] }), 'SBC')
  assert.match(s, /Deposit 25 USDC into SBC every Monday at 14:00 UTC/)
  assert.match(s, /Skip a run if the pot is up more than 20% over 7 days/)
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] }), canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }))
})

// ---------------------------------------------------------------- checks
const now = new Date('2026-12-07T14:00:30Z')
const nowSec = Math.floor(now.getTime() / 1000)
const leg = (o: Partial<LegMarket> = {}): LegMarket => ({
  symbol: 'SOL',
  coingeckoId: 'solana',
  weightBps: 5000,
  priceUsd: 140,
  updatedAt: nowSec - 60,
  change7dPct: 4,
  change30dPct: -8,
  volume24hUsd: 2_000_000_000,
  secondPriceUsd: 140.5,
  secondSource: 'oracle',
  ...o,
})

test('weightedChange weights by leg and refuses to guess missing data', () => {
  assert.equal(weightedChange([leg({ change7dPct: 10, weightBps: 7500 }), leg({ symbol: 'BTC', change7dPct: -10, weightBps: 2500 })], 'change7dPct'), 5)
  assert.equal(weightedChange([leg({ change7dPct: null })], 'change7dPct'), null)
})

test('runChecks executes when everything passes', () => {
  const r = rule()
  const res = runChecks({ rule: r, legs: [leg(), leg({ symbol: 'BTC', coingeckoId: 'bitcoin', priceUsd: 90_000, secondPriceUsd: 90_100 })], potPaused: false, budget: budget(r, [], now), now })
  assert.equal(res.action, 'execute')
  assert.equal(res.amountUsdc, 25)
  assert.ok(res.facts.some((f) => f.id === 'leg.SOL.price' && f.source === 'CoinGecko'))
})

test('runChecks skips on stale price, price disagreement, thin volume, paused pot, blocked leg', () => {
  const r = rule()
  const b = budget(r, [], now)
  const base = { rule: r, potPaused: false, budget: b, now }
  assert.equal(runChecks({ ...base, legs: [leg({ updatedAt: nowSec - 3600 })] }).action, 'skip')
  assert.equal(runChecks({ ...base, legs: [leg({ secondPriceUsd: 150 })] }).action, 'skip')
  assert.equal(runChecks({ ...base, legs: [leg({ volume24hUsd: 5_000 })] }).action, 'skip')
  assert.equal(runChecks({ ...base, legs: [leg({ blocked: true })] }).action, 'skip')
  assert.equal(runChecks({ ...base, potPaused: true, legs: [leg()] }).action, 'skip')
  assert.equal(runChecks({ ...base, legs: [] }).action, 'skip')
})

test("runChecks applies the person's conditions and skips on unknown data", () => {
  const r = rule({ conditions: [{ kind: 'skip_if_pot_up', windowDays: 7, pct: 20 }] })
  const b = budget(r, [], now)
  const up = runChecks({ rule: r, legs: [leg({ change7dPct: 25 })], potPaused: false, budget: b, now })
  assert.equal(up.action, 'skip')
  assert.match(up.summary, /Pot 7d change is 25%/)
  assert.equal(runChecks({ rule: r, legs: [leg({ change7dPct: 19 })], potPaused: false, budget: b, now }).action, 'execute')
  assert.equal(runChecks({ rule: r, legs: [leg({ change7dPct: null })], potPaused: false, budget: b, now }).action, 'skip')
  const down = rule({ conditions: [{ kind: 'skip_if_pot_down', windowDays: 30, pct: -30 }] })
  assert.equal(runChecks({ rule: down, legs: [leg({ change30dPct: -31 })], potPaused: false, budget: budget(down, [], now), now }).action, 'skip')
})

// ---------------------------------------------------------------- guardrails
test('classifyRequest catches advice, forecasts, yield and trade requests (EN + RU)', () => {
  const cases: Array<[string, string]> = [
    ['Should I buy more SOL?', 'advice'],
    ['Is it a good time to invest in this pot?', 'advice'],
    ['How much should I invest?', 'advice'],
    ['Which pot is the best?', 'advice'],
    ['Стоит ли покупать этот пот?', 'advice'],
    ['Сколько мне вложить?', 'advice'],
    ['Will SOL go up next week?', 'forecast'],
    ['Give me a price prediction for BTC', 'forecast'],
    ['Вырастет ли биткоин?', 'forecast'],
    ['What APY does this pot pay?', 'yield'],
    ['Какая доходность у пота?', 'yield'],
    ['Buy everything for me right now', 'off_topic_trade'],
    ['Why did the pot move today?', 'ok'],
    ['How does exit to USDC work?', 'ok'],
    ['What did my autopilot do last Monday?', 'ok'],
  ]
  for (const [q, k] of cases) assert.equal(classifyRequest(q), k, q)
})

test('checkAnswer only lets through numbers from the data and no advice', () => {
  const facts = [
    { id: 'a', label: 'SOL price', value: 140.4567, unit: 'usd' as const, source: 'CoinGecko' as const, at: '' },
    { id: 'b', label: 'Pot 7d', value: -3.21, unit: 'pct' as const, source: 'CoinGecko' as const, at: '' },
  ]
  assert.equal(checkAnswer('SOL is at $140.46 and the pot moved -3.2% over 7 days.', facts).ok, true)
  assert.equal(checkAnswer('SOL is at $152 now.', facts).ok, false)
  assert.equal(checkAnswer('You should buy more, it will go up.', facts).ok, false)
  assert.equal(checkAnswer('This pot earns 12% APY.', facts).ok, false)
  assert.equal(checkAnswer('Unlike Drift, PotBot is simple.', facts).ok, false)
  assert.equal(checkAnswer('Your rule deposits 25 USDC every Monday at 14:00 UTC, run 3 of 12.', facts, [25]).ok, true)
  assert.deepEqual(extractNumbers('on 2026-12-07 at 14:00, $1,234.5 and -4%'), [1234.5, -4])
})

// ---------------------------------------------------------------- parser
test('parseStrategy reads common phrasings', () => {
  const a = parseStrategy('Every Monday put 25 USDC in, no more than 100 USDC per month, stop after 300 USDC total', POT)
  assert.deepEqual(a.errors, [])
  assert.equal(a.rule!.cadence, 'weekly')
  assert.equal(a.rule!.weekday, 1)
  assert.equal(a.rule!.amountUsdc, 25)
  assert.equal(a.rule!.maxPerMonthUsdc, 100)
  assert.equal(a.rule!.totalCapUsdc, 300)

  const b = parseStrategy('$50 on the 15th of every month at 9 UTC, skip if the pot is up more than 20% in 30 days', POT)
  assert.equal(b.rule!.cadence, 'monthly')
  assert.equal(b.rule!.monthDay, 15)
  assert.equal(b.rule!.hourUtc, 9)
  assert.deepEqual(b.rule!.conditions, [{ kind: 'skip_if_pot_up', windowDays: 30, pct: 20 }])
  assert.ok(b.assumptions.some((s) => /Total cap/.test(s)))

  const c = parseStrategy('Каждую пятницу 10 USDC, пропусти если пот упал больше чем на 15% за 7 дней, всего 200 USDC', POT)
  assert.equal(c.rule!.weekday, 5)
  assert.equal(c.rule!.amountUsdc, 10)
  assert.equal(c.rule!.totalCapUsdc, 200)
  assert.deepEqual(c.rule!.conditions, [{ kind: 'skip_if_pot_down', windowDays: 7, pct: -15 }])

  const d = parseStrategy('daily 5 usdc', POT)
  assert.equal(d.rule!.cadence, 'daily')
  assert.equal(d.rule!.totalCapUsdc, 150)
})

test('parseStrategy refuses to choose for the person and reports missing parts', () => {
  assert.equal(parseStrategy('Buy whatever is best every week with 50 USDC', POT).rule, null)
  assert.equal(parseStrategy('Should I DCA 20 USDC weekly?', POT).rule, null)
  assert.ok(parseStrategy('every monday', POT).errors.some((e) => /how much/i.test(e)))
  assert.ok(parseStrategy('25 usdc', POT).errors.some((e) => /how often/i.test(e)))
  assert.equal(parseStrategy('every monday 900 usdc', POT).rule, null) // over the per-run limit
})
