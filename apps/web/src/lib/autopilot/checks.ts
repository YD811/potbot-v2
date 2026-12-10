/**
 * Pre-run checks. Before every scheduled deposit the agent looks at live CoinGecko market data for
 * each leg of the pot, compares it with a second source, and checks the person's own conditions.
 * Any failed check means SKIP (never "buy more"). Every number that drives the decision is kept
 * as a Fact with its source and timestamp, so the Copilot can only quote numbers that exist here.
 */
import { LIMITS, round6, type Budget, type StrategyRule } from './strategy'

export interface LegMarket {
  symbol: string
  coingeckoId: string
  weightBps: number
  /** CoinGecko price, USD. */
  priceUsd: number
  /** CoinGecko last_updated_at, unix seconds. */
  updatedAt: number
  change7dPct: number | null
  change30dPct: number | null
  volume24hUsd: number | null
  /** Independent price for the same asset: the pot program's oracle account or a Jupiter quote. */
  secondPriceUsd?: number | null
  secondSource?: 'oracle' | 'jupiter'
  /** Leg is blocked on-chain (issuer pause / freeze): deposits would price it wrong. */
  blocked?: boolean
}

export interface Fact {
  id: string
  label: string
  value: number
  unit: 'usd' | 'pct' | 'usdc' | 'sec'
  source: 'CoinGecko' | 'Solana' | 'Jupiter' | 'PotBot'
  at: string
}

export interface Check {
  name: string
  pass: boolean
  detail: string
}

export interface CheckResult {
  action: 'execute' | 'skip'
  amountUsdc: number
  potChange7dPct: number | null
  potChange30dPct: number | null
  checks: Check[]
  facts: Fact[]
  /** One-line, factual reason. No advice. */
  summary: string
}

export interface CheckInput {
  rule: StrategyRule
  legs: LegMarket[]
  potPaused: boolean
  budget: Budget
  now: Date
  /** Legs CoinGecko returned no data for. Any entry means skip. */
  missingData?: string[]
  /** The person's USDC account on-chain: is the agent still the delegate, for how much, balance. */
  wallet?: { delegateOk: boolean; allowanceUsdc: number; balanceUsdc: number }
}

/** Weighted change of the pot from its legs' changes; null if any weighted leg lacks data. */
export function weightedChange(legs: LegMarket[], key: 'change7dPct' | 'change30dPct'): number | null {
  const total = legs.reduce((s, l) => s + l.weightBps, 0)
  if (!total) return null
  let acc = 0
  for (const l of legs) {
    const v = l[key]
    if (l.weightBps > 0 && (v === null || !Number.isFinite(v))) return null
    acc += (l.weightBps / total) * (v ?? 0)
  }
  return round2(acc)
}

export function runChecks(input: CheckInput): CheckResult {
  const { rule, legs, budget, now } = input
  const at = now.toISOString()
  const checks: Check[] = []
  const facts: Fact[] = []
  const nowSec = Math.floor(now.getTime() / 1000)

  // 1. Pot state on-chain.
  checks.push({ name: 'pot_active', pass: !input.potPaused, detail: input.potPaused ? 'The pot is paused on-chain.' : 'The pot accepts deposits.' })

  // 2. Budget (person's caps).
  facts.push({ id: 'budget.remaining_total', label: 'Remaining total budget', value: budget.remainingTotal, unit: 'usdc', source: 'PotBot', at })
  if (budget.remainingThisMonth !== null) {
    facts.push({ id: 'budget.remaining_month', label: 'Remaining budget this month', value: budget.remainingThisMonth, unit: 'usdc', source: 'PotBot', at })
  }
  checks.push({
    name: 'budget',
    pass: budget.allowedThisRun > 0,
    detail: budget.allowedThisRun > 0 ? `This run may deposit ${budget.allowedThisRun} USDC.` : 'The total or monthly cap is reached.',
  })

  // 2b. On-chain allowance and balance (the hard limit the person signed).
  if (input.wallet) {
    const w = input.wallet
    const need = budget.allowedThisRun
    facts.push({ id: 'wallet.allowance', label: 'Agent allowance left on-chain', value: w.allowanceUsdc, unit: 'usdc', source: 'Solana', at })
    facts.push({ id: 'wallet.balance', label: 'Your USDC balance', value: w.balanceUsdc, unit: 'usdc', source: 'Solana', at })
    checks.push({ name: 'allowance', pass: w.delegateOk && w.allowanceUsdc >= need, detail: w.delegateOk ? `On-chain allowance is ${w.allowanceUsdc} USDC.` : 'The allowance was revoked or given to another address.' })
    checks.push({ name: 'balance', pass: w.balanceUsdc >= need, detail: `Your USDC balance is ${w.balanceUsdc}.` })
  }

  // 3. Market data per leg.
  if (input.missingData?.length) checks.push({ name: 'market_data', pass: false, detail: `No CoinGecko data for ${input.missingData.join(', ')}.` })
  if (!legs.length) checks.push({ name: 'market_data', pass: false, detail: 'No market data for the pot legs.' })
  for (const l of legs) {
    const age = nowSec - l.updatedAt
    facts.push({ id: `leg.${l.symbol}.price`, label: `${l.symbol} price`, value: l.priceUsd, unit: 'usd', source: 'CoinGecko', at: new Date(l.updatedAt * 1000).toISOString() })
    const fresh = l.priceUsd > 0 && age >= -60 && age <= LIMITS.maxPriceAgeSec
    checks.push({
      name: `fresh_price.${l.symbol}`,
      pass: fresh,
      detail: fresh ? `${l.symbol} price is ${Math.max(0, age)} s old.` : `${l.symbol} price is missing or older than ${LIMITS.maxPriceAgeSec / 60} min.`,
    })
    if (l.secondPriceUsd && l.secondPriceUsd > 0) {
      const dev = round2((Math.abs(l.priceUsd - l.secondPriceUsd) / l.secondPriceUsd) * 100)
      const src = l.secondSource === 'jupiter' ? 'Jupiter' : 'Solana'
      facts.push({ id: `leg.${l.symbol}.second_price`, label: `${l.symbol} price (${l.secondSource})`, value: l.secondPriceUsd, unit: 'usd', source: src, at })
      facts.push({ id: `leg.${l.symbol}.deviation`, label: `${l.symbol} CoinGecko vs ${l.secondSource} gap`, value: dev, unit: 'pct', source: 'PotBot', at })
      checks.push({
        name: `price_agreement.${l.symbol}`,
        pass: dev <= LIMITS.maxPriceDeviationPct,
        detail: `${l.symbol}: CoinGecko and ${l.secondSource} differ by ${dev}% (limit ${LIMITS.maxPriceDeviationPct}%).`,
      })
    }
    if (l.volume24hUsd !== null) {
      facts.push({ id: `leg.${l.symbol}.volume24h`, label: `${l.symbol} 24h volume`, value: round2(l.volume24hUsd), unit: 'usd', source: 'CoinGecko', at })
      checks.push({
        name: `liquidity.${l.symbol}`,
        pass: l.volume24hUsd >= LIMITS.minLegVolumeUsd,
        detail: `${l.symbol} 24h volume is $${Math.round(l.volume24hUsd).toLocaleString('en-US')} (floor $${LIMITS.minLegVolumeUsd.toLocaleString('en-US')}).`,
      })
    }
    if (l.blocked) checks.push({ name: `leg_open.${l.symbol}`, pass: false, detail: `${l.symbol} is paused or frozen by its issuer.` })
    if (l.change7dPct !== null) facts.push({ id: `leg.${l.symbol}.change7d`, label: `${l.symbol} 7d change`, value: round2(l.change7dPct), unit: 'pct', source: 'CoinGecko', at })
    if (l.change30dPct !== null) facts.push({ id: `leg.${l.symbol}.change30d`, label: `${l.symbol} 30d change`, value: round2(l.change30dPct), unit: 'pct', source: 'CoinGecko', at })
  }

  // 4. The person's own conditions.
  const potChange7dPct = weightedChange(legs, 'change7dPct')
  const potChange30dPct = weightedChange(legs, 'change30dPct')
  if (potChange7dPct !== null) facts.push({ id: 'pot.change7d', label: 'Pot 7d change (weighted)', value: potChange7dPct, unit: 'pct', source: 'CoinGecko', at })
  if (potChange30dPct !== null) facts.push({ id: 'pot.change30d', label: 'Pot 30d change (weighted)', value: potChange30dPct, unit: 'pct', source: 'CoinGecko', at })
  for (const c of rule.conditions) {
    const v = c.windowDays === 7 ? potChange7dPct : potChange30dPct
    const name = `condition.${c.kind}.${c.windowDays}d`
    if (v === null) {
      // Unknown data never satisfies a condition: skip rather than guess.
      checks.push({ name, pass: false, detail: `No ${c.windowDays}d data to evaluate your condition.` })
    } else if (c.kind === 'skip_if_pot_up') {
      checks.push({ name, pass: v <= c.pct, detail: `Pot ${c.windowDays}d change is ${v}%. Your rule skips above +${c.pct}%.` })
    } else {
      checks.push({ name, pass: v >= c.pct, detail: `Pot ${c.windowDays}d change is ${v}%. Your rule skips below ${c.pct}%.` })
    }
  }

  const failed = checks.filter((c) => !c.pass)
  const action = failed.length ? 'skip' : 'execute'
  return {
    action,
    amountUsdc: action === 'execute' ? budget.allowedThisRun : 0,
    potChange7dPct,
    potChange30dPct,
    checks,
    facts,
    summary: action === 'execute' ? `All ${checks.length} checks passed. Depositing ${budget.allowedThisRun} USDC as your rule says.` : `Skipped: ${failed.map((f) => f.detail).join(' ')}`,
  }
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}
