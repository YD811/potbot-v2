// Run: npm run test:long-tail (node:test via tsx, react-server condition so 'server-only' resolves)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allocateBasket, concentration, parseUsdToCents, parsePctToBps, bpsToPct, equalWeightsBps, formatCents, liquidityContext, quoteCheck,
} from './portfolio'
import { mapAsset, mapPools, mapSafety, poolFlags, num } from './normalize'
import { discoverAsset, MarketDataError, normalizeMint, __resetCache } from './coingecko.server'
import { snapshotPayload, SNAPSHOT_DEMO_MINTS } from './fixtures'
import { createLimiter } from './rate-limit'
import { parseOrder, quoteLeg, QuoteError, USDC_MINT } from './jupiter-quote.server'

const SOL = 'So11111111111111111111111111111111111111112'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

// ── allocation ──────────────────────────────────────────────────────────────
test('allocations always sum exactly to the budget', () => {
  const weightSets = [[3333, 3333, 3334], [5000, 5000], [1, 9999], [2000, 2000, 2000, 2000, 2000], [1234, 2345, 3456, 2965]]
  const budgets = [1n, 7n, 99n, 100001n, 123456789n, 33333n]
  for (const w of weightSets) for (const b of budgets) {
    if (b < BigInt(w.length)) continue
    const legs = w.map((weightBps, i) => ({ mint: 'm' + i, weightBps }))
    const out = allocateBasket(b, legs)
    assert.equal(out.reduce((s, r) => s + r.amountMinor, 0n), b, `budget ${b} weights ${w}`)
  }
})

test('largest remainder goes to the right leg', () => {
  const out = allocateBasket(100n, [{ mint: 'a', weightBps: 3333 }, { mint: 'b', weightBps: 3333 }, { mint: 'c', weightBps: 3334 }])
  assert.deepEqual(out.map(r => r.amountMinor), [33n, 33n, 34n])
})

test('allocation rejects invalid baskets', () => {
  assert.throws(() => allocateBasket(100n, [{ mint: 'a', weightBps: 10000 }]), /two to five/)
  assert.throws(() => allocateBasket(100n, Array.from({ length: 6 }, (_, i) => ({ mint: 'm' + i, weightBps: i ? 1666 : 1670 }))), /two to five/)
  assert.throws(() => allocateBasket(100n, [{ mint: 'a', weightBps: 5000 }, { mint: 'a', weightBps: 5000 }]), /Duplicate/)
  assert.throws(() => allocateBasket(100n, [{ mint: 'a', weightBps: 5000 }, { mint: 'b', weightBps: 4999 }]), /100%/)
  assert.throws(() => allocateBasket(100n, [{ mint: 'a', weightBps: 10000 }, { mint: 'b', weightBps: 0 }]), /Invalid weight/)
  assert.throws(() => allocateBasket(0n, [{ mint: 'a', weightBps: 5000 }, { mint: 'b', weightBps: 5000 }]), /positive/)
})

test('concentration: HHI, largest weight, effective assets', () => {
  const eq = concentration([{ mint: 'a', weightBps: 2500 }, { mint: 'b', weightBps: 2500 }, { mint: 'c', weightBps: 2500 }, { mint: 'd', weightBps: 2500 }])
  assert.equal(eq.hhi, 0.25)
  assert.equal(eq.effectiveAssets, 4)
  const skew = concentration([{ mint: 'a', weightBps: 7000 }, { mint: 'b', weightBps: 2000 }, { mint: 'c', weightBps: 1000 }])
  assert.equal(skew.largestWeightBps, 7000)
  assert.ok(Math.abs(skew.hhi - 0.54) < 1e-12)
})

test('input parsing is exact', () => {
  assert.equal(parseUsdToCents('1,000'), 100000n)
  assert.equal(parseUsdToCents('$12.5'), 1250n)
  assert.equal(parseUsdToCents('0.01'), 1n)
  assert.throws(() => parseUsdToCents('1.001'))
  assert.throws(() => parseUsdToCents('0'))
  assert.throws(() => parseUsdToCents('-5'))
  assert.throws(() => parseUsdToCents('1e6'))
  assert.throws(() => parseUsdToCents('100000001'))
  assert.equal(parsePctToBps('33.33'), 3333)
  assert.equal(parsePctToBps('12.5'), 1250)
  assert.throws(() => parsePctToBps('12.555'))
  assert.equal(bpsToPct(1250), '12.5')
  assert.equal(bpsToPct(1205), '12.05')
  assert.equal(bpsToPct(10000), '100')
  assert.equal(formatCents(123456789n), '$1,234,567.89')
  for (let n = 1; n <= 5; n++) assert.equal(equalWeightsBps(n).reduce((a, b) => a + b, 0), 10000)
  assert.deepEqual(equalWeightsBps(3), [3334, 3333, 3333])
})

// ── mapping ─────────────────────────────────────────────────────────────────
const meta = { source: 'coingecko-onchain' as const, observedAt: '2026-12-07T23:09:00Z', servedAt: '2026-12-07T23:09:01Z', cacheTtlSeconds: 60 }

test('maps the recorded snapshot for every demo mint', () => {
  assert.ok(SNAPSHOT_DEMO_MINTS.length >= 3)
  for (const { mint } of SNAPSHOT_DEMO_MINTS) {
    const r = snapshotPayload(mint)!
    const a = mapAsset(mint, r.token, r.pools, meta)
    assert.equal(a.mint, mint)
    assert.ok(a.symbol)
    assert.ok(a.priceUsd !== null && a.priceUsd > 0)
    assert.ok(a.pools.length > 0)
    for (const p of a.pools) assert.ok(p.dex, 'dex name resolved from included')
  }
})

test('null and missing metrics stay null, never zero', () => {
  const a = mapAsset(SOL, { data: { attributes: { address: SOL, name: 'X', symbol: 'X', price_usd: null, market_cap_usd: null, volume_usd: {} } } }, { data: [] }, meta)
  assert.equal(a.priceUsd, null)
  assert.equal(a.marketCapUsd, null)
  assert.equal(a.volume24hUsd, null)
  assert.equal(a.totalReserveUsd, null)
  assert.deepEqual(a.pools, [])
  assert.equal(num('-1'), null)
  assert.equal(num(''), null)
  assert.equal(num('1.5'), 1.5)
})

test('mapping rejects mismatched mint and malformed pools', () => {
  assert.throws(() => mapAsset(SOL, { data: { attributes: { address: JUP } } }, { data: [] }, meta), /mismatch/)
  assert.throws(() => mapPools({ data: 'nope' }, meta.observedAt), /Invalid pool data/)
})

test('pool flags: new pool, thin reserve, reserve far above volume', () => {
  const at = '2026-12-07T23:00:00Z'
  assert.deepEqual(poolFlags({ reserveUsd: 1_000_000, volume24hUsd: 500_000, createdAt: '2026-12-05T00:00:00Z' }, at), ['new-pool'])
  assert.deepEqual(poolFlags({ reserveUsd: 10_000, volume24hUsd: 5_000, createdAt: '2024-01-01T00:00:00Z' }, at), ['thin-reserve'])
  assert.deepEqual(poolFlags({ reserveUsd: 1_800_000_000, volume24hUsd: 3_400_000, createdAt: '2025-01-01T00:00:00Z' }, at), ['reserve-volume-mismatch'])
  assert.deepEqual(poolFlags({ reserveUsd: 14_000_000, volume24hUsd: 93_000_000, createdAt: '2026-05-01T00:00:00Z' }, at), [])
  assert.deepEqual(poolFlags({ reserveUsd: null, volume24hUsd: null, createdAt: null }, at), [])
})

test('liquidity context ignores flagged pools', () => {
  const r = snapshotPayload(SOL)!
  const a = mapAsset(SOL, r.token, r.pools, meta)
  const ctx = liquidityContext(10_000, a.pools)
  assert.ok(ctx.pool)
  assert.equal(ctx.pool!.flags.length, 0)
  assert.ok(ctx.flaggedPools > 0, 'snapshot has flagged SOL pools')
  assert.equal(ctx.level, 'ok')
  assert.equal(liquidityContext(1_000_000, a.pools).level, 'high')
  assert.equal(liquidityContext(100, []).level, 'unknown')
})

// ── adapter: modes and upstream errors ─────────────────────────────────────
const tokenBody = (mint: string) => ({ data: { attributes: { address: mint, name: 'Jupiter', symbol: 'JUP', price_usd: '0.2', volume_usd: { h24: '1' } } } })
const poolsBody = { data: [{ attributes: { address: 'P1', name: 'JUP / SOL', reserve_in_usd: '100000', volume_usd: { h24: '50000' }, pool_created_at: '2024-01-01T00:00:00Z' }, relationships: { dex: { data: { id: 'orca', type: 'dex' } } } }], included: [{ id: 'orca', type: 'dex', attributes: { name: 'Orca' } }] }

function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init)) as typeof fetch
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

async function withKey<T>(fn: () => Promise<T>) {
  const prev = process.env.COINGECKO_PRO_API_KEY
  process.env.COINGECKO_PRO_API_KEY = 'test-key'
  __resetCache()
  try { return await fn() } finally { if (prev === undefined) delete process.env.COINGECKO_PRO_API_KEY; else process.env.COINGECKO_PRO_API_KEY = prev }
}

test('live: calls token and pools endpoints with the server key header', () => withKey(async () => {
  const seen: { url: string; key: string | null }[] = []
  const a = await discoverAsset(JUP, {
    mode: 'live',
    fetchImpl: fakeFetch((url, init) => {
      seen.push({ url, key: new Headers(init?.headers).get('x-cg-pro-api-key') })
      return url.includes('/pools') ? json(poolsBody) : json(tokenBody(JUP))
    }),
  })
  assert.equal(a.source, 'coingecko-onchain')
  assert.equal(a.pools[0].dex, 'Orca')
  assert.deepEqual(seen.map(s => s.url).sort(), [
    `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}`,
    `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}/info`,
    `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}/pools?include=dex`,
  ])
  assert.ok(seen.every(s => s.key === 'test-key'))
}))

test('live: 429 maps to 429 with Retry-After', () => withKey(async () => {
  await assert.rejects(
    discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(() => json({ status: { error_code: 429 } }, 429, { 'retry-after': '12' })) }),
    (e: unknown) => e instanceof MarketDataError && e.status === 429 && e.retryAfterSeconds === 12,
  )
}))

test('live: timeout maps to 504', () => withKey(async () => {
  await assert.rejects(
    discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(() => { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e }) }),
    (e: unknown) => e instanceof MarketDataError && e.status === 504,
  )
}))

test('live: 404, auth failure and malformed body', () => withKey(async () => {
  await assert.rejects(discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(() => json({}, 404)) }), (e: unknown) => e instanceof MarketDataError && e.status === 404)
  __resetCache()
  await assert.rejects(discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(() => json({}, 401)) }), (e: unknown) => e instanceof MarketDataError && e.status === 503)
  __resetCache()
  await assert.rejects(discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(() => new Response('<html>', { status: 200 })) }), (e: unknown) => e instanceof MarketDataError && e.status === 502)
  __resetCache()
  await assert.rejects(discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(url => url.includes('/pools') ? json(poolsBody) : json(tokenBody(SOL))) }), (e: unknown) => e instanceof MarketDataError && e.status === 502)
}))

test('live: responses are cached for the TTL', () => withKey(async () => {
  let calls = 0
  const f = fakeFetch(url => { calls++; return url.includes('/pools') ? json(poolsBody) : json(tokenBody(JUP)) })
  await discoverAsset(JUP, { mode: 'live', fetchImpl: f })
  await discoverAsset(JUP, { mode: 'live', fetchImpl: f })
  assert.equal(calls, 3)
}))

test('live without a key fails closed', async () => {
  const prev = process.env.COINGECKO_PRO_API_KEY
  delete process.env.COINGECKO_PRO_API_KEY
  __resetCache()
  try {
    await assert.rejects(discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(() => json(tokenBody(JUP))) }), (e: unknown) => e instanceof MarketDataError && e.status === 503)
  } finally { if (prev !== undefined) process.env.COINGECKO_PRO_API_KEY = prev }
})

test('snapshot mode: labelled source, unknown mint is a clear 404', async () => {
  const a = await discoverAsset(BONK, { mode: 'snapshot' })
  assert.equal(a.source, 'coingecko-onchain-snapshot')
  assert.equal(a.cacheTtlSeconds, 0)
  await assert.rejects(discoverAsset('jtojtomepa8beP8AuQc6eXt34FD5ibDAKnPgdEMcPRo', { mode: 'snapshot' }).then(() => { throw new Error('should fail') }, e => { throw e }),
    (e: unknown) => e instanceof MarketDataError && e.status === 404 && /Snapshot mode/.test(e.message))
})

test('mint validation', () => {
  assert.equal(normalizeMint(` ${SOL} `), SOL)
  assert.throws(() => normalizeMint('not-a-mint'), (e: unknown) => e instanceof MarketDataError && e.status === 400)
  assert.throws(() => normalizeMint('0'.repeat(44)), (e: unknown) => e instanceof MarketDataError && e.status === 400)
})

test('rate limiter: fixed window per key', () => {
  const allow = createLimiter(2)
  assert.ok(allow('a', 0).ok)
  assert.ok(allow('a', 1).ok)
  const third = allow('a', 2)
  assert.equal(third.ok, false)
  assert.equal(third.retryAfterSeconds, 60)
  assert.ok(allow('b', 2).ok)
  assert.ok(allow('a', 60_001).ok)
})

// ── Jupiter read-only quote ────────────────────────────────────────────────
test('quote check: executable price and deviation vs CoinGecko', () => {
  // $1,000 -> 4,974.07941 JUP (6 decimals) at CoinGecko price $0.2004497516
  const r = quoteCheck(100000n, '4974079410', 6, 0.2004497516)
  assert.ok(Math.abs(r.executablePriceUsd! - 0.201042) < 1e-6)
  assert.ok(Math.abs(r.deviation! - 0.00295) < 1e-4)
  assert.deepEqual(quoteCheck(100000n, '0', 6, 1), { executablePriceUsd: null, deviation: null })
  assert.equal(quoteCheck(100000n, '1000000', 6, null).deviation, null)
})

test('parseOrder: reads impact and route, refuses a transaction', () => {
  const body = { outputMint: JUP, outAmount: '4974079410', priceImpactPct: '0.00038', transaction: null, routePlan: [{ swapInfo: { label: 'JupiterZ' } }, { swapInfo: { label: 'JupiterZ' } }, { swapInfo: { label: 'Whirlpool' } }] }
  const q = parseOrder(body, JUP, '1000000000', 't')
  assert.equal(q.priceImpact, 0.00038)
  assert.deepEqual(q.routeLabels, ['JupiterZ', 'Whirlpool'])
  assert.throws(() => parseOrder({ ...body, transaction: 'AAAA' }, JUP, '1', 't'), /Unexpected transaction/)
  assert.throws(() => parseOrder({ ...body, outAmount: '0' }, JUP, '1', 't'), /no output/)
  assert.throws(() => parseOrder({ ...body, outputMint: SOL }, JUP, '1', 't'), /mismatch/)
})

test('quoteLeg: USDC in, no taker, maps 429 and timeout', async () => {
  let url = ''
  const ok = await quoteLeg(JUP, 100000n, fakeFetch(u => { url = u; return json({ outputMint: JUP, outAmount: '5', priceImpactPct: '0', transaction: null, routePlan: [] }) }))
  assert.equal(ok.inAmountUsdcAtomic, '1000000000')
  assert.ok(url.includes(`inputMint=${USDC_MINT}`) && url.includes(`outputMint=${JUP}`) && url.includes('amount=1000000000'))
  assert.ok(!url.includes('taker'))
  await assert.rejects(quoteLeg(JUP, 100n, fakeFetch(() => json({}, 429, { 'retry-after': '5' }))), (e: unknown) => e instanceof QuoteError && e.status === 429 && e.retryAfterSeconds === 5)
  await assert.rejects(quoteLeg(JUP, 100n, fakeFetch(() => { const e = new Error('t'); e.name = 'TimeoutError'; throw e })), (e: unknown) => e instanceof QuoteError && e.status === 504)
  await assert.rejects(quoteLeg(USDC_MINT, 100n, fakeFetch(() => json({}))), (e: unknown) => e instanceof QuoteError && e.status === 400)
  await assert.rejects(quoteLeg(JUP, 0n, fakeFetch(() => json({}))), (e: unknown) => e instanceof QuoteError && e.status === 400)
})

// ── token safety (info endpoint) ───────────────────────────────────────────
test('safety: maps info fields, rejects other mints, failure does not break lookup', () => withKey(async () => {
  const info = { data: { attributes: { address: JUP, gt_score: 88.5, gt_verified: true, mint_authority: 'no', freeze_authority: 'yes', is_honeypot: 'unknown', holders: { count: 900000, distribution_percentage: { top_10: '41.2' } } } } }
  assert.deepEqual(mapSafety(info, JUP), { gtScore: 88.5, gtVerified: true, mintAuthority: 'no', freezeAuthority: 'yes', isHoneypot: null, holdersCount: 900000, top10HoldersPct: 41.2 })
  assert.equal(mapSafety(info, SOL), null)
  const a = await discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(url => url.endsWith('/info') ? json({}, 500) : url.includes('/pools') ? json(poolsBody) : json(tokenBody(JUP))) })
  assert.equal(a.safety, null)
  assert.equal(a.pools.length, 1)
  __resetCache()
  const b = await discoverAsset(JUP, { mode: 'live', fetchImpl: fakeFetch(url => url.endsWith('/info') ? json(info) : url.includes('/pools') ? json(poolsBody) : json(tokenBody(JUP))) })
  assert.equal(b.safety?.freezeAuthority, 'yes')
}))

test('snapshot carries token info for every demo mint', async () => {
  for (const { mint } of SNAPSHOT_DEMO_MINTS) {
    const a = await discoverAsset(mint, { mode: 'snapshot' })
    assert.ok(a.safety, `safety for ${mint}`)
    assert.ok(a.safety!.gtScore !== null)
  }
  const usdc = await discoverAsset(USDC_MINT, { mode: 'snapshot' })
  assert.equal(usdc.safety!.mintAuthority, 'yes')
})
