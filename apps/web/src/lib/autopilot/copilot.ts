/**
 * Copilot, the explaining half of the agent. Pure parts (testable): intent routing, the facts
 * pack, "why did it move" contributions and the template answers used when no LLM is configured
 * or when an LLM answer fails the guardrail check. The template answers are the ground truth:
 * the LLM may only rephrase the same facts.
 */
import type { Fact, LegMarket } from './checks'
import { weightedChange } from './checks'
import { describeRule, type StrategyRule } from './strategy'

export const FEES = { entryPct: 0.3, exitPct: 0.5, conversionPct: 0.1 }

export type Intent = 'why_moved' | 'last_run' | 'exit' | 'entry' | 'rule' | 'risks' | 'overview'

export function detectIntent(q: string): Intent {
  const t = q.toLowerCase()
  if (/(why|what).*(move|moved|drop|dropped|fell|rose|up|down|change)|почему|двигал|упал|вырос|изменил/.test(t)) return 'why_moved'
  if (/(last|latest|previous|recent)\s+(run|buy|deposit)|what did (my|the) (autopilot|agent)|skipp?ed|последн|пропустил|что сделал/.test(t)) return 'last_run'
  if (/exit|withdraw|sell|cash out|redeem|выход|вывест|вывод|продать/.test(t)) return 'exit'
  if (/entry|deposit|fee|join|buy in|вход|депозит|комисс/.test(t)) return 'entry'
  if (/rule|strategy|schedule|next run|limit|cap|правил|стратеги|расписан|лимит/.test(t)) return 'rule'
  if (/risk|safe|liquidity|concentrat|риск|ликвидн|безопасн/.test(t)) return 'risks'
  return 'overview'
}

export interface Contribution {
  symbol: string
  weightPct: number
  changePct: number
  contributionPct: number
}

/** Each leg's contribution to the pot's weighted move: weight × leg change. */
export function contributions(legs: LegMarket[], key: 'change7dPct' | 'change30dPct' = 'change7dPct'): Contribution[] {
  const total = legs.reduce((s, l) => s + l.weightBps, 0) || 1
  return legs
    .filter((l) => l[key] !== null)
    .map((l) => {
      const w = l.weightBps / total
      return { symbol: l.symbol, weightPct: r2(w * 100), changePct: r2(l[key] as number), contributionPct: r2(w * (l[key] as number)) }
    })
    .sort((a, b) => Math.abs(b.contributionPct) - Math.abs(a.contributionPct))
}

export interface RunView {
  slot: string
  status: string
  amount_usdc: number
  summary: string | null
  signature: string | null
  created_at: string
}

export interface CopilotContext {
  potName: string
  potSymbol: string
  legs: LegMarket[]
  facts: Fact[]
  rule?: StrategyRule | null
  runs?: RunView[]
  dataAt: string
}

/** Facts pack: market facts + contributions, everything the answer may quote. */
export function buildFacts(ctx: Omit<CopilotContext, 'facts'>): Fact[] {
  const at = ctx.dataAt
  const facts: Fact[] = []
  for (const l of ctx.legs) {
    facts.push({ id: `leg.${l.symbol}.price`, label: `${l.symbol} price`, value: l.priceUsd, unit: 'usd', source: 'CoinGecko', at })
    if (l.change7dPct !== null) facts.push({ id: `leg.${l.symbol}.change7d`, label: `${l.symbol} 7d change`, value: r2(l.change7dPct), unit: 'pct', source: 'CoinGecko', at })
    if (l.change30dPct !== null) facts.push({ id: `leg.${l.symbol}.change30d`, label: `${l.symbol} 30d change`, value: r2(l.change30dPct), unit: 'pct', source: 'CoinGecko', at })
    if (l.volume24hUsd !== null) facts.push({ id: `leg.${l.symbol}.volume24h`, label: `${l.symbol} 24h volume`, value: Math.round(l.volume24hUsd), unit: 'usd', source: 'CoinGecko', at })
    facts.push({ id: `leg.${l.symbol}.weight`, label: `${l.symbol} target weight`, value: r2(l.weightBps / 100), unit: 'pct', source: 'Solana', at })
  }
  const p7 = weightedChange(ctx.legs, 'change7dPct')
  const p30 = weightedChange(ctx.legs, 'change30dPct')
  if (p7 !== null) facts.push({ id: 'pot.change7d', label: 'Pot 7d change (weighted)', value: p7, unit: 'pct', source: 'CoinGecko', at })
  if (p30 !== null) facts.push({ id: 'pot.change30d', label: 'Pot 30d change (weighted)', value: p30, unit: 'pct', source: 'CoinGecko', at })
  for (const c of contributions(ctx.legs)) facts.push({ id: `contrib.${c.symbol}.7d`, label: `${c.symbol} contribution to the 7d move`, value: c.contributionPct, unit: 'pct', source: 'PotBot', at })
  for (const r of ctx.runs ?? []) facts.push({ id: `run.${r.slot}.amount`, label: `Run ${r.slot} amount`, value: Number(r.amount_usdc), unit: 'usdc', source: 'Solana', at: r.created_at })
  return facts
}

/** Numbers that may appear in any answer besides facts: the rule and the protocol's fixed fees. */
export function allowedNumbers(rule?: StrategyRule | null): number[] {
  const out = [FEES.entryPct, FEES.exitPct, FEES.conversionPct]
  if (rule) {
    out.push(rule.amountUsdc, rule.totalCapUsdc, rule.hourUtc)
    if (rule.maxPerMonthUsdc) out.push(rule.maxPerMonthUsdc)
    for (const c of rule.conditions) out.push(c.pct, Math.abs(c.pct), c.windowDays)
  }
  return out
}

const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`)

/** Deterministic answer for an intent, built only from the context. */
export function templateAnswer(intent: Intent, ctx: CopilotContext): string {
  const pot = `${ctx.potName} (${ctx.potSymbol})`
  const src = `Data by CoinGecko, ${ctx.dataAt.slice(0, 16).replace('T', ' ')} UTC.`
  const p7 = weightedChange(ctx.legs, 'change7dPct')
  switch (intent) {
    case 'why_moved': {
      const cs = contributions(ctx.legs)
      if (p7 === null || !cs.length) return `I don't have complete 7-day data for every leg of ${pot}, so I can't break the move down. ${src}`
      const top = cs.slice(0, 3).map((c) => `${c.symbol} ${sign(c.changePct)}% at ${c.weightPct}% weight → ${sign(c.contributionPct)} pts`)
      return `${pot} moved ${sign(p7)}% over 7 days (weighted by target weights). Biggest contributors: ${top.join('; ')}. A leg's contribution is its weight times its own price change. ${src}`
    }
    case 'last_run': {
      const r = ctx.runs?.[0]
      if (!r) return 'Your Autopilot has not run yet.'
      const what = r.status === 'executed' ? `deposited ${Number(r.amount_usdc)} USDC` : r.status === 'skipped' ? 'skipped the deposit' : 'failed before completing'
      return `Last run (${r.slot}): the agent ${what}. ${r.summary ?? ''}${r.signature ? ' The transaction is linked in your run log.' : ''}`.trim()
    }
    case 'exit':
      return `You can leave a pot at any time by returning your index tokens. Two ways: in kind (you receive your share of each asset) or converted to USDC in the same transaction, with a minimum amount the program guarantees. Exit fee is ${FEES.exitPct}%. Autopilot never exits for you; revoking the Autopilot allowance does not touch tokens you already hold.`
    case 'entry':
      return `A deposit is in USDC. The program prices the pot from its oracle, takes a ${FEES.entryPct}% entry fee and mints index tokens at the pot's NAV, with a minimum you receive or the transaction fails. With Autopilot, the agent does exactly this on your schedule and sends the index tokens to your wallet in the same transaction.`
    case 'rule':
      return ctx.rule ? `Your rule: ${describeRule(ctx.rule, ctx.potSymbol)} You can revoke the allowance in your wallet at any time and the agent stops.` : 'You have no Autopilot rule for this pot yet. You can write one in plain words, for example "25 USDC every Monday, stop after 300 USDC".'
    case 'risks': {
      const thin = ctx.legs.filter((l) => l.volume24hUsd !== null && l.volume24hUsd < 1_000_000).map((l) => l.symbol)
      const maxW = [...ctx.legs].sort((a, b) => b.weightBps - a.weightBps)[0]
      const parts = [`${pot} holds ${ctx.legs.length} assets. Its value moves with their prices and can go down.`]
      if (maxW) parts.push(`The largest leg is ${maxW.symbol} at ${r2(maxW.weightBps / 100)}% target weight.`)
      if (thin.length) parts.push(`Legs with under $1M 24h volume on CoinGecko: ${thin.join(', ')}.`)
      parts.push('Autopilot skips a run if prices are stale, sources disagree, volume is thin or a leg is frozen.')
      return `${parts.join(' ')} ${src}`
    }
    default: {
      const legs = ctx.legs.map((l) => `${l.symbol} ${r2(l.weightBps / 100)}%`).join(', ')
      return `${pot} holds: ${legs}.${p7 !== null ? ` Weighted 7d change: ${sign(p7)}%.` : ''} Ask me why it moved, how entry and exit work, or what your Autopilot did. ${src}`
    }
  }
}

function r2(n: number) {
  return Math.round(n * 100) / 100
}
