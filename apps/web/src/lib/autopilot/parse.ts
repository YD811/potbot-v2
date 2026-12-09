/**
 * Text → StrategyRule, deterministic. The LLM parser (parse-llm.server.ts) is optional and its
 * output goes through the same `validateRule`; this parser is the fallback when no LLM key is set
 * and the reference the LLM is tested against.
 *
 * The pot is never parsed from text: the person picks it in the UI. The parser refuses requests
 * that ask the agent to choose for them ("buy whatever is best").
 */
import { classifyRequest } from './guardrails'
import { validateRule, type Condition, type StrategyRule } from './strategy'

export interface ParseResult {
  rule: StrategyRule | null
  errors: string[]
  /** Fields the parser filled with a default, shown in the preview so nothing is hidden. */
  assumptions: string[]
}

/** Word match that also works for Cyrillic (JS `\b` is ASCII-only). */
const word = (src: string) => new RegExp(`(?<!\\p{L})(?:${src})(?!\\p{L})`, 'iu')

const DAYS: Array<[RegExp, number]> = [
  [word('sun(?:day)?s?|воскресенье|воскресенья|воскресеньям'), 0],
  [word('mon(?:day)?s?|понедельник|понедельника|понедельникам'), 1],
  [word('tue(?:s(?:day)?)?s?|вторник|вторника|вторникам'), 2],
  [word('wed(?:nesday)?s?|среда|среду|среды|средам'), 3],
  [word('thu(?:rs(?:day)?)?s?|четверг|четверга|четвергам'), 4],
  [word('fri(?:day)?s?|пятница|пятницу|пятницы|пятницам'), 5],
  [word('sat(?:urday)?s?|суббота|субботу|субботы|субботам'), 6],
]

const NUM = String.raw`(\d+(?:[.,]\d+)?)`
const USD = String.raw`(?:usdc|usd|\$|dollars?|долл\w*|баксов)`

function num(s: string): number {
  return Number(s.replace(',', '.'))
}

export const DEFAULT_HOUR_UTC = 14

export function parseStrategy(text: string, potMint: string): ParseResult {
  const t = ` ${text.toLowerCase()} `
  const errors: string[] = []
  const assumptions: string[] = []

  const kind = classifyRequest(text)
  if (kind !== 'ok' || /\b(best|whatever|you\s+(choose|pick|decide))\b|(сам\s+выбери|на\s+твой\s+выбор|что\s+лучше)/iu.test(text)) {
    return { rule: null, errors: ['Autopilot only runs a rule you choose: a pot, an amount and a schedule. It does not pick assets, amounts or timing for you.'], assumptions }
  }

  // Amount per run: "$25", "25 usdc", "25 dollars". The first amount not tied to a cap.
  const capMonth = t.match(new RegExp(String.raw`(?:max(?:imum)?|no\s+more\s+than|up\s+to|at\s+most|cap|не\s+больше|максимум|до)\s*\$?\s*${NUM}\s*${USD}?\s*(?:a|per|each|в|за)\s*(?:month|месяц)`))
  const capTotal = t.match(new RegExp(String.raw`(?:(?:total|in\s+total|overall|stop\s+(?:after|at)|budget(?:\s+of)?|всего|итого|общий\s+лимит|лимит)\s*(?:of\s+)?\$?\s*${NUM}\s*${USD}?|\$?\s*${NUM}\s*${USD}?\s*(?:in\s+total|total|всего))`))
  const stripped = t.replace(capMonth?.[0] ?? '\u0000', ' ').replace(capTotal?.[0] ?? '\u0000', ' ')
  const amt = stripped.match(new RegExp(String.raw`\$\s*${NUM}|${NUM}\s*${USD}`))
  const amountUsdc = amt ? num(amt[1] ?? amt[2]) : NaN
  if (!Number.isFinite(amountUsdc)) errors.push('Say how much USDC per run, e.g. "25 USDC".')

  // Cadence.
  let cadence: StrategyRule['cadence'] | null = null
  let weekday: number | undefined
  let monthDay: number | undefined
  const day = DAYS.find(([re]) => re.test(t))
  if (/\b(daily|every\s+day|each\s+day)\b|кажд\p{L}+\s+день|ежедневн/u.test(t)) cadence = 'daily'
  else if (/\b(monthly|every\s+month|each\s+month|a\s+month)\b|кажд\p{L}+\s+месяц|ежемесячн|раз\s+в\s+месяц/u.test(t) && !/per\s+month.*(week|day)/.test(t)) cadence = 'monthly'
  if (!cadence && (day || /\b(weekly|every\s+week|each\s+week|a\s+week)\b|кажд\p{L}+\s+недел|еженедельн|раз\s+в\s+недел/u.test(t))) cadence = 'weekly'
  // "per month" alone is a cap, not a cadence; a weekday wins.
  if (cadence === 'monthly' && day && capMonth) cadence = 'weekly'
  if (!cadence) errors.push('Say how often: daily, weekly (e.g. "every Monday") or monthly.')
  if (cadence === 'weekly') {
    if (day) weekday = day[1]
    else {
      weekday = 1
      assumptions.push('Runs on Monday (no weekday given).')
    }
  }
  if (cadence === 'monthly') {
    const md = t.match(/\b(?:on\s+the\s+)?(\d{1,2})(?:st|nd|rd|th)\b|(\d{1,2})[-\s]?(?:го|числа)/u)
    const v = md ? Number(md[1] ?? md[2]) : NaN
    if (Number.isInteger(v) && v >= 1 && v <= 28) monthDay = v
    else {
      monthDay = 1
      assumptions.push('Runs on day 1 of the month (no day given, or after the 28th).')
    }
  }

  // Hour.
  let hourUtc = DEFAULT_HOUR_UTC
  const hr = t.match(/\bat\s+(\d{1,2})(?::00)?\s*(am|pm)?\s*utc\b|\bв\s+(\d{1,2})(?::00)?\s*utc\b|\b(\d{1,2}):00\s*utc\b/u)
  if (hr) {
    let h = Number(hr[1] ?? hr[3] ?? hr[4])
    if (hr[2] === 'pm' && h < 12) h += 12
    if (hr[2] === 'am' && h === 12) h = 0
    hourUtc = h
  } else assumptions.push(`Runs at ${DEFAULT_HOUR_UTC}:00 UTC (no UTC hour given).`)

  // Caps.
  const maxPerMonthUsdc = capMonth ? num(capMonth[1]) : undefined
  let totalCapUsdc = capTotal ? num(capTotal[1] ?? capTotal[2]) : NaN
  if (!Number.isFinite(totalCapUsdc) && Number.isFinite(amountUsdc)) {
    totalCapUsdc = Math.min(amountUsdc * (cadence === 'daily' ? 30 : cadence === 'weekly' ? 12 : 6), 5_000)
    totalCapUsdc = Math.max(totalCapUsdc, amountUsdc)
    assumptions.push(`Total cap ${totalCapUsdc} USDC (none given). This is the most the agent can ever spend; you approve it on-chain.`)
  }

  // Conditions.
  const conditions: Condition[] = []
  const condRe = /(skip|pause|don'?t\s+buy|no\s+buy|пропусти\p{L}*|не\s+покупа\p{L}*)[^.;]*?(up|rose|risen|pumped|выр\p{L}+|выше|down|fell|dropped|упа\p{L}+|ниже)\s*(?:more\s+than|over|by|above|больше(?:\s+чем)?\s*(?:на)?|на)?\s*(\d+(?:[.,]\d+)?)\s*%(?:[^.;]*?(\d+)\s*(?:d\b|days?|дн\p{L}*))?/giu
  for (const m of text.matchAll(condRe)) {
    const up = /^(up|rose|risen|pumped|выр|выше)/iu.test(m[2])
    const pct = num(m[3])
    const win = Number(m[4] ?? 7)
    const windowDays = win >= 15 ? 30 : 7
    if (!m[4]) assumptions.push('Condition window 7 days (none given).')
    else if (win !== 7 && win !== 30) assumptions.push(`Condition window rounded to ${windowDays} days (supported: 7 or 30).`)
    conditions.push(up ? { kind: 'skip_if_pot_up', windowDays, pct } : { kind: 'skip_if_pot_down', windowDays, pct: -pct })
  }

  if (errors.length) return { rule: null, errors, assumptions }
  const rule: StrategyRule = {
    version: 1,
    potMint,
    amountUsdc,
    cadence: cadence!,
    ...(weekday !== undefined ? { weekday } : {}),
    ...(monthDay !== undefined ? { monthDay } : {}),
    hourUtc,
    ...(maxPerMonthUsdc !== undefined ? { maxPerMonthUsdc } : {}),
    totalCapUsdc,
    conditions,
  }
  const v = validateRule(rule)
  return v.ok ? { rule, errors: [], assumptions } : { rule: null, errors: v.errors, assumptions }
}
