import type { PoolInfo } from './types'

export type BasketLeg = { mint: string; weightBps: number }
export type Allocation = BasketLeg & { amountMinor: bigint }

export const MIN_LEGS = 2
export const MAX_LEGS = 5
export const MAX_BUDGET_CENTS = 100_000_000_00n // $100M simulation ceiling

/** Pure simulation only. Values are not on-chain share quotes. Largest-remainder rounding: legs always sum to the budget. */
export function allocateBasket(amountMinor: bigint, legs: readonly BasketLeg[]): Allocation[] {
  if (amountMinor <= 0n) throw new Error('Amount must be positive')
  if (legs.length < MIN_LEGS || legs.length > MAX_LEGS) throw new Error('Select two to five assets')
  if (new Set(legs.map(l => l.mint)).size !== legs.length) throw new Error('Duplicate asset')
  if (legs.some(l => !l.mint || !Number.isInteger(l.weightBps) || l.weightBps <= 0 || l.weightBps > 10000)) throw new Error('Invalid weight')
  if (legs.reduce((s, l) => s + l.weightBps, 0) !== 10000) throw new Error('Weights must total 100%')
  const rows = legs.map(l => {
    const product = amountMinor * BigInt(l.weightBps)
    return { ...l, amountMinor: product / 10000n, remainder: product % 10000n }
  })
  let remaining = amountMinor - rows.reduce((s, r) => s + r.amountMinor, 0n)
  const order = rows.map((r, i) => ({ i, remainder: r.remainder })).sort((a, b) => a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1)
  for (const { i } of order) {
    if (remaining === 0n) break
    rows[i].amountMinor += 1n
    remaining -= 1n
  }
  return rows.map(({ mint, weightBps, amountMinor: allocated }) => ({ mint, weightBps, amountMinor: allocated }))
}

export function concentration(legs: readonly BasketLeg[]) {
  allocateBasket(10000n, legs)
  const hhi = legs.reduce((s, l) => s + (l.weightBps / 10000) ** 2, 0)
  return {
    largestWeightBps: Math.max(...legs.map(l => l.weightBps)),
    /** Herfindahl-Hirschman index on weights, 1/n (equal) to 1 (single asset). */
    hhi,
    /** 1 / HHI: how many equally weighted assets this basket behaves like. */
    effectiveAssets: 1 / hhi,
  }
}

/** "1,234.56" or "1234.5" dollars to integer cents. Rejects more than two decimals instead of rounding silently. */
export function parseUsdToCents(input: string): bigint {
  const s = input.replace(/[,\s$]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Enter a budget in dollars with at most two decimals')
  const [whole, frac = ''] = s.split('.')
  const cents = BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2))
  if (cents <= 0n) throw new Error('Budget must be positive')
  if (cents > MAX_BUDGET_CENTS) throw new Error('Budget is above the $100,000,000 simulation limit')
  return cents
}

/** "12.5" percent to 1250 basis points. Two decimals keep weights exact in integer bps. */
export function parsePctToBps(input: string): number {
  const s = input.trim()
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) throw new Error('Use a percentage with at most two decimals')
  const [whole, frac = ''] = s.split('.')
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2))
}

export function bpsToPct(bps: number): string {
  const whole = Math.floor(bps / 100)
  const frac = bps % 100
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}`
}

/** Equal weights in bps that sum to exactly 10,000; the leftover basis points go to the first legs. */
export function equalWeightsBps(n: number): number[] {
  if (!Number.isInteger(n) || n <= 0) return []
  const base = Math.floor(10000 / n)
  const extra = 10000 - base * n
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0))
}

export const formatCents = (c: bigint) => {
  const neg = c < 0n
  const abs = neg ? -c : c
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${neg ? '-' : ''}$${whole}.${(abs % 100n).toString().padStart(2, '0')}`
}

export type LiquidityLevel = 'ok' | 'watch' | 'high' | 'unknown'
export const LIQUIDITY_RULES = { watchShare: 0.005, highShare: 0.02 } as const

/**
 * Context, not a quote: compares a leg's simulated size with the deepest pool that carries no data-quality flag.
 * Reserves are not executable liquidity; a real fill depends on routing and price impact.
 */
export function liquidityContext(amountUsd: number, pools: readonly PoolInfo[]) {
  const clean = pools.filter(p => p.flags.length === 0 && p.reserveUsd !== null && p.reserveUsd > 0)
  const deepest = clean.reduce<PoolInfo | null>((best, p) => (best === null || (p.reserveUsd ?? 0) > (best.reserveUsd ?? 0) ? p : best), null)
  if (!deepest || deepest.reserveUsd === null) return { level: 'unknown' as LiquidityLevel, share: null, pool: null, flaggedPools: pools.length - clean.length }
  const share = amountUsd / deepest.reserveUsd
  const level: LiquidityLevel = share >= LIQUIDITY_RULES.highShare ? 'high' : share >= LIQUIDITY_RULES.watchShare ? 'watch' : 'ok'
  return { level, share, pool: deepest, flaggedPools: pools.length - clean.length }
}

/**
 * Cross-check a read-only Jupiter quote against the CoinGecko price.
 * executablePriceUsd = USD spent / tokens received. deviation > 0 means the route pays more than the CoinGecko price.
 */
export function quoteCheck(amountCents: bigint, outAmountAtomic: string, decimals: number | null, coingeckoPriceUsd: number | null) {
  if (decimals === null || !/^\d+$/.test(outAmountAtomic) || outAmountAtomic === '0') return { executablePriceUsd: null, deviation: null }
  const tokens = Number(outAmountAtomic) / 10 ** decimals
  const executablePriceUsd = Number(amountCents) / 100 / tokens
  const deviation = coingeckoPriceUsd && coingeckoPriceUsd > 0 ? executablePriceUsd / coingeckoPriceUsd - 1 : null
  return { executablePriceUsd, deviation }
}
