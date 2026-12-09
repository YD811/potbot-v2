import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HYBRID_DENYLIST, HYBRID_POTS, HYBRID_RULES, TREASURY_XSTOCK, type HybridPotDef } from './config'
import { buildHybridPot, buildHybridPots, hybridWeights, narrativeGap, passesGate, sleeveCandidates, sleeveIndex, type HybridRaw } from './hybrid'
import { loadHybridRaw } from './hybrid-load'
import { HYBRID_DEVNET_ASSETS, HYBRID_DEVNET_POTS } from './hybrid-devnet'
import { isUsMarketOpen, NYSE_HOLIDAYS, usMarketState } from './market-hours'
import recorded from './fixtures/hybrid-raw.json'
import snapshot from './fixtures/garden-snapshot.json'
import type { HybridPot } from './types'

const RAW = recorded as unknown as HybridRaw
const flat = (w: number[][] | null) => (w ?? []).flat()
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

function raw(over: Partial<HybridRaw> = {}): HybridRaw {
  const ids = ['s1', 's2', 's3', 'c1', 'c2', 'c3']
  return {
    observedAt: '2026-12-09T00:00:00Z',
    categories: { theme: ['c1', 'c2', 'c3'] },
    markets: ids.map((id, i) => ({ id, symbol: id, name: id, current_price: 10, market_cap: 1e8, price_change_percentage_7d_in_currency: id.startsWith('s') ? 5 : -10, price_change_percentage_14d_in_currency: i })),
    addresses: Object.fromEntries(ids.map(id => [id, `mint-${id}`])),
    onchain: Object.fromEntries(ids.map((id, i) => [`mint-${id}`, { reserveUsd: 1_000_000 * (i + 1), volume24hUsd: 100_000 }])),
    btcTreasury: [],
    history: {},
    ...over,
  }
}
const DEF: HybridPotDef = {
  id: 't', kind: 'hybrid', name: 'T', color: '#000', blurb: '', maxLegs: 4,
  sleeves: [{ kind: 'stock', source: { ids: ['s1', 's2', 's3'] }, weightBps: 5000 }, { kind: 'crypto', source: { category: 'theme' }, weightBps: 5000 }],
}

test('gate: a token with a Solana address but no liquidity or no volume is dropped', () => {
  assert.equal(passesGate({ reserveUsd: 0, volume24hUsd: 1e9 }), false)
  assert.equal(passesGate({ reserveUsd: HYBRID_RULES.minReserveUsd, volume24hUsd: HYBRID_RULES.minSolanaVolumeUsd }), true)
  assert.equal(passesGate({ reserveUsd: HYBRID_RULES.minReserveUsd - 1, volume24hUsd: 1e9 }), false)
  assert.equal(passesGate({ reserveUsd: 1e9, volume24hUsd: HYBRID_RULES.minSolanaVolumeUsd - 1 }), false)
  assert.equal(passesGate(undefined), false)
  const r = raw()
  r.onchain['mint-s3'] = { reserveUsd: 0, volume24hUsd: 0 }
  r.onchain['mint-c3'] = { reserveUsd: 9e9, volume24hUsd: 0 }
  const pot = buildHybridPot(DEF, r)
  assert.deepEqual(pot.legs.map(l => l.id), ['s2', 's1', 'c2', 'c1'])
})

test('legs: the most liquid on Solana win, two per sleeve, with their onchain numbers', () => {
  const pot = buildHybridPot(DEF, raw())
  assert.equal(pot.status, 'ok')
  assert.deepEqual(pot.legs.map(l => l.id), ['s3', 's2', 'c3', 'c2'])
  assert.deepEqual(pot.legs.map(l => l.isStock), [true, true, false, false])
  assert.equal(pot.legs[0].reserveUsd, 3_000_000)
  assert.equal(pot.legs[0].volume24hSolanaUsd, 100_000)
  assert.ok(pot.legs[0].issuer)
  assert.equal(pot.legs[2].issuer, null)
  assert.equal(pot.reserveUsd, 3e6 + 2e6 + 6e6 + 5e6)
})

test('weights: sum to 10000, equal inside a sleeve, no leg above the cap', () => {
  const cap = HYBRID_RULES.legCap * 10_000
  assert.deepEqual(hybridWeights([{ weightBps: 5000, legs: 2 }, { weightBps: 5000, legs: 2 }]), [[2500, 2500], [2500, 2500]])
  // One leg in a 50% sleeve is capped at 40%; the rest goes to the other sleeve.
  assert.deepEqual(hybridWeights([{ weightBps: 5000, legs: 2 }, { weightBps: 5000, legs: 1 }]), [[3000, 3000], [4000]])
  for (const shape of [[2, 2], [2, 1], [1, 2], [3, 1], [1, 3], [2, 3]]) {
    const w = flat(hybridWeights(shape.map(legs => ({ weightBps: 5000, legs }))))
    assert.equal(sum(w), 10_000, shape.join('+'))
    assert.ok(w.every(x => Number.isInteger(x) && x > 0 && x <= cap), shape.join('+'))
  }
  assert.equal(sum(flat(hybridWeights([{ weightBps: 3333, legs: 2 }, { weightBps: 6667, legs: 1 }]))), 10_000)
  // Two legs cannot both stay under 40%, and an empty sleeve is not a hybrid.
  assert.equal(hybridWeights([{ weightBps: 5000, legs: 1 }, { weightBps: 5000, legs: 1 }]), null)
  assert.equal(hybridWeights([{ weightBps: 5000, legs: 3 }, { weightBps: 5000, legs: 0 }]), null)
  const thin = buildHybridPot(DEF, raw({ categories: { theme: [] } }))
  assert.equal(thin.status, 'nodata')
  assert.deepEqual(thin.legs, [])
})

test('treasury sleeve: a company counts only through the explicit map, never by a similar name', () => {
  const sleeve = { kind: 'stock' as const, source: { treasury: 'bitcoin' as const }, weightBps: 5000 }
  const companies = [
    { name: 'Coinbase Global', symbol: 'COIN.US', total_holdings: 10 },
    { name: 'MicroStrategy lookalike', symbol: 'MSTR.L', total_holdings: 999 },
    { name: 'Strategy', symbol: 'MSTR.US', total_holdings: 500 },
    { name: 'Coinbase', total_holdings: 50 },
    { name: 'Tesla', symbol: 'TSLA.US', total_holdings: 100 },
  ]
  assert.deepEqual(sleeveCandidates(sleeve, { categories: {}, btcTreasury: companies }), ['microstrategy-xstock', 'coinbase-xstock'])
  assert.deepEqual(sleeveCandidates(sleeve, { categories: {}, btcTreasury: [] }), [])
  assert.deepEqual(sleeveCandidates({ ...sleeve, source: { treasury: 'solana' } }, { categories: {}, btcTreasury: companies }), [])
  assert.ok(Object.keys(TREASURY_XSTOCK).every(k => /^[A-Z0-9]+\.[A-Z]+$/.test(k)))
})

test('narrative gap: stocks minus tokens, with its sign', () => {
  assert.ok(Math.abs((narrativeGap(0.05, -0.1) as number) - 0.15) < 1e-12)
  assert.ok((narrativeGap(-0.2, -0.05) as number) < 0)
  assert.equal(narrativeGap(null, 0.1), null)
  const pot = buildHybridPot(DEF, raw())
  assert.ok(Math.abs((pot.sleeveChange7d.stock as number) - 0.05) < 1e-12)
  assert.ok(Math.abs((pot.sleeveChange7d.crypto as number) + 0.1) < 1e-12)
  assert.ok(Math.abs((pot.narrativeGap as number) - 0.15) < 1e-12)
  assert.ok(Math.abs((pot.change7d as number) + 0.025) < 1e-12)
})

test('denied and repeated tokens are never legs', () => {
  const id = HYBRID_DENYLIST[1]
  const r = raw()
  r.markets.push({ id, symbol: 'x', market_cap: 1e9, current_price: 1 })
  r.addresses[id] = 'mint-denied'
  r.onchain['mint-denied'] = { reserveUsd: 9e9, volume24hUsd: 9e9 }
  r.categories.theme = [id, 's3', 'c1', 'c2']
  const pot = buildHybridPot(DEF, r)
  assert.ok(!pot.legs.some(l => l.id === id))
  assert.equal(pot.legs.filter(l => l.id === 's3').length, 1)
  assert.deepEqual(pot.legs.filter(l => !l.isStock).map(l => l.id), ['c2', 'c1'])
})

test('history: a sleeve is an index from 100; a leg without history leaves the lines empty', () => {
  assert.deepEqual(sleeveIndex([[10, 11, 12], [100, 100, 50]]), [100, 105, 85])
  assert.deepEqual(sleeveIndex([[1, 2, 3, 4], [5, 5]]), [100, 116.67])
  assert.deepEqual(sleeveIndex([[1, 2], undefined]), [])
  const r = raw({ history: { s3: [10, 20], s2: [10, 10], c3: [10, 5], c2: [10, 5] } })
  const pot = buildHybridPot(DEF, r)
  assert.deepEqual(pot.history.stock, [100, 150])
  assert.deepEqual(pot.history.crypto, [100, 50])
})

test('US market hours: session, weekends, holidays and early closes for 2026 and 2027', () => {
  const at = (iso: string) => new Date(iso)
  // Wednesday 9 Dec 2026, New York is UTC-5.
  assert.equal(isUsMarketOpen(at('2026-12-09T14:29:00Z')), false)
  assert.equal(usMarketState(at('2026-12-09T14:29:00Z')).reason, 'before open')
  assert.equal(isUsMarketOpen(at('2026-12-09T14:30:00Z')), true)
  assert.equal(isUsMarketOpen(at('2026-12-09T20:59:00Z')), true)
  assert.equal(usMarketState(at('2026-12-09T21:00:00Z')).reason, 'after close')
  // Summer time: New York is UTC-4.
  assert.equal(isUsMarketOpen(at('2026-07-01T13:30:00Z')), true)
  assert.equal(isUsMarketOpen(at('2026-07-01T20:00:00Z')), false)
  assert.equal(usMarketState(at('2026-12-12T17:00:00Z')).reason, 'weekend')
  for (const d of ['2026-01-19', '2026-04-03', '2026-07-03', '2026-11-26', '2026-12-25', '2027-03-26', '2027-06-18', '2027-07-05', '2027-12-24']) {
    assert.equal(usMarketState(at(`${d}T17:00:00Z`)).reason, 'holiday', d)
  }
  // Early close at 13:00 New York time.
  assert.equal(isUsMarketOpen(at('2026-11-27T17:59:00Z')), true)
  assert.equal(isUsMarketOpen(at('2026-11-27T18:00:00Z')), false)
  assert.equal(NYSE_HOLIDAYS.size, 20)
  // No holiday falls on a weekend.
  for (const d of NYSE_HOLIDAYS) assert.ok(![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay()), d)
})

test('loader: makes the documented calls in batches of 30 and survives a missing history', async () => {
  const calls: string[] = []
  const many = Array.from({ length: 40 }, (_, i) => `cat${i}`)
  const data = await loadHybridRaw(async p => {
    calls.push(p.split('?')[0].split('/').slice(0, 5).join('/'))
    if (p.startsWith('coins/list')) return [...RAW.markets.map(m => ({ id: m.id, platforms: { solana: RAW.addresses[m.id] } })), ...many.map(id => ({ id, platforms: { solana: `mint-${id}` } })), { id: 'no-solana', platforms: { ethereum: '0x' } }]
    if (p.includes('category=')) return [{ id: 'no-solana', market_cap: 9e12 }, ...many.map(id => ({ id, market_cap: 1e6 }))]
    if (p.startsWith('coins/markets')) return RAW.markets
    if (p.startsWith('onchain/')) return { data: p.split('/').pop()!.split(',').map(a => ({ attributes: { address: a, total_reserve_in_usd: String(RAW.onchain[a]?.reserveUsd ?? 0), volume_usd: { h24: String(RAW.onchain[a]?.volume24hUsd ?? 0) } } })) }
    if (p.startsWith('companies/')) return { companies: RAW.btcTreasury }
    throw new Error('no history')
  }, new Date('2026-12-09T00:00:00Z'))
  assert.equal(calls[0], 'coins/list')
  assert.equal(calls.filter(c => c === 'coins/markets').length, 3)
  assert.ok(calls.filter(c => c.startsWith('onchain/networks/solana/tokens/multi')).length >= 2)
  assert.ok(calls.includes('companies/public_treasury/bitcoin'))
  assert.ok(!data.categories['depin'].includes('no-solana'))
  assert.equal(data.categories['depin'].length, HYBRID_RULES.categoryCandidates)
  assert.deepEqual(data.history, {})
  const pots = buildHybridPots(data)
  assert.ok(pots.every(p => p.history.stock.length === 0))
  assert.equal(pots.find(p => p.id === 'btc')!.status, 'ok')
})

test('recorded data: four Hybrid Pots, weights 10000, cap kept, both halves present, snapshot in step', () => {
  const pots = buildHybridPots(RAW)
  assert.deepEqual(pots.map(p => p.id), HYBRID_POTS.map(p => p.id))
  for (const p of pots) {
    assert.equal(p.status, 'ok', p.id)
    assert.equal(sum(p.legs.map(l => l.weightBps)), 10_000, p.id)
    assert.ok(p.legs.length >= HYBRID_RULES.minLegs && p.legs.length <= HYBRID_RULES.maxLegs, p.id)
    assert.ok(p.legs.every(l => l.weightBps <= HYBRID_RULES.legCap * 10_000 && l.reserveUsd >= HYBRID_RULES.minReserveUsd && l.volume24hSolanaUsd >= HYBRID_RULES.minSolanaVolumeUsd), p.id)
    assert.ok(p.legs.some(l => l.isStock) && p.legs.some(l => !l.isStock), p.id)
    assert.ok(Math.abs((p.narrativeGap as number) - ((p.sleeveChange7d.stock as number) - (p.sleeveChange7d.crypto as number))) < 1e-12)
    assert.ok(p.history.stock.length > 60 && p.history.stock.length === p.history.crypto.length, p.id)
    assert.ok(!p.legs.some(l => HYBRID_DENYLIST.includes(l.id)))
  }
  assert.deepEqual(pots.find(p => p.id === 'btc')!.legs.map(l => l.symbol), ['MSTRX', 'COINX', 'CBBTC'])
  assert.deepEqual((snapshot as unknown as { hybrid: HybridPot[] }).hybrid, JSON.parse(JSON.stringify(pots)))
})

test('devnet Hybrid Pots: weights by the same rule, xStocks with 8 decimals, one Pot per Hybrid Pot', () => {
  assert.deepEqual(HYBRID_DEVNET_POTS.map(p => p.hybridId), HYBRID_POTS.map(p => p.id))
  for (const p of HYBRID_DEVNET_POTS) {
    assert.equal(sum(p.legs.map(l => l[1])), 10_000, p.symbol)
    assert.ok(p.legs.every(l => l[1] <= HYBRID_RULES.legCap * 10_000), p.symbol)
    assert.ok(p.legs.length <= HYBRID_RULES.maxLegs)
  }
  assert.deepEqual(HYBRID_DEVNET_POTS.find(p => p.symbol === 'HBTC')!.legs, [['MSTRX', 3000], ['COINX', 3000], ['CBBTC', 4000]])
  assert.ok(HYBRID_DEVNET_ASSETS.filter(a => a.isStock).every(a => a.decimals === 8 && a.symbol.endsWith('X') && a.coingeckoId.endsWith('-xstock')))
  // Every devnet mint is the one CoinGecko lists for that coin.
  for (const a of HYBRID_DEVNET_ASSETS) assert.equal(RAW.addresses[a.coingeckoId] ?? a.mint, a.mint, a.symbol)
  assert.equal(new Set(HYBRID_DEVNET_ASSETS.map(a => a.mint)).size, HYBRID_DEVNET_ASSETS.length)
})
