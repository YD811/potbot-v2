/**
 * Pot Autopilot: the strategy rule a person writes and the agent executes.
 *
 * The rule is the person's own decision. The agent never picks the pot, the amount or the timing;
 * it only runs this rule on schedule, inside the hard limits below, and skips a run when a check
 * fails. Everything here is pure (no I/O) so the scheduler and the limits are unit-tested.
 */

export type Cadence = 'daily' | 'weekly' | 'monthly'

/** Conditions the person may attach. Each one can only make the agent buy LESS (skip a run). */
export type Condition =
  /** Skip when the pot's weighted price change over the window is above `pct` (e.g. +20). */
  | { kind: 'skip_if_pot_up'; windowDays: 7 | 30; pct: number }
  /** Skip when the pot's weighted price change over the window is below `pct` (e.g. -30). */
  | { kind: 'skip_if_pot_down'; windowDays: 7 | 30; pct: number }

export interface StrategyRule {
  version: 1
  /** Index mint of the pot (base58). */
  potMint: string
  /** USDC per run. */
  amountUsdc: number
  cadence: Cadence
  /** Weekly: 0 = Sunday … 6 = Saturday (UTC). */
  weekday?: number
  /** Monthly: day of month 1–28 (UTC), so every month has it. */
  monthDay?: number
  /** Hour of the run, UTC. */
  hourUtc: number
  /** Optional cap per calendar month (UTC). */
  maxPerMonthUsdc?: number
  /** Total the agent may ever spend. This is also the on-chain SPL allowance the person signs. */
  totalCapUsdc: number
  /** Optional end date (ISO). */
  endsAt?: string
  conditions: Condition[]
}

/** Hard limits of the agent. Not user-configurable: the rule must fit inside them. */
export const LIMITS = {
  minRunUsdc: 1, // pot_index MIN_DEPOSIT
  maxRunUsdc: 500,
  maxTotalCapUsdc: 5_000,
  maxConditions: 4,
  /** Max relative gap between CoinGecko and the second source (oracle / Jupiter) for any leg. */
  maxPriceDeviationPct: 2,
  /** Max age of a CoinGecko price used for a decision. */
  maxPriceAgeSec: 15 * 60,
  /** Max legs whose 24h volume is under `minLegVolumeUsd` before the run is skipped. */
  minLegVolumeUsd: 100_000,
} as const

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export interface ValidationResult {
  ok: boolean
  errors: string[]
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

/** Strict validation. Anything an LLM produced goes through this before a person sees a preview. */
export function validateRule(r: unknown): ValidationResult {
  const errors: string[] = []
  const x = r as Partial<StrategyRule>
  if (!x || typeof x !== 'object') return { ok: false, errors: ['rule is not an object'] }
  if (x.version !== 1) errors.push('version must be 1')
  if (typeof x.potMint !== 'string' || !BASE58.test(x.potMint)) errors.push('potMint must be a base58 address')
  if (typeof x.amountUsdc !== 'number' || !Number.isFinite(x.amountUsdc)) errors.push('amountUsdc must be a number')
  else {
    if (x.amountUsdc < LIMITS.minRunUsdc) errors.push(`amountUsdc must be at least ${LIMITS.minRunUsdc}`)
    if (x.amountUsdc > LIMITS.maxRunUsdc) errors.push(`amountUsdc must be at most ${LIMITS.maxRunUsdc}`)
    if (Math.round(x.amountUsdc * 1e6) !== x.amountUsdc * 1e6) errors.push('amountUsdc has more than 6 decimals')
  }
  if (!['daily', 'weekly', 'monthly'].includes(x.cadence as string)) errors.push('cadence must be daily, weekly or monthly')
  if (x.cadence === 'weekly' && !(Number.isInteger(x.weekday) && x.weekday! >= 0 && x.weekday! <= 6)) errors.push('weekly needs weekday 0–6')
  if (x.cadence === 'monthly' && !(Number.isInteger(x.monthDay) && x.monthDay! >= 1 && x.monthDay! <= 28)) errors.push('monthly needs monthDay 1–28')
  if (!(Number.isInteger(x.hourUtc) && x.hourUtc! >= 0 && x.hourUtc! <= 23)) errors.push('hourUtc must be 0–23')
  if (typeof x.totalCapUsdc !== 'number' || !Number.isFinite(x.totalCapUsdc)) errors.push('totalCapUsdc must be a number')
  else {
    if (x.totalCapUsdc > LIMITS.maxTotalCapUsdc) errors.push(`totalCapUsdc must be at most ${LIMITS.maxTotalCapUsdc}`)
    if (typeof x.amountUsdc === 'number' && x.totalCapUsdc < x.amountUsdc) errors.push('totalCapUsdc must cover at least one run')
  }
  if (x.maxPerMonthUsdc !== undefined) {
    if (typeof x.maxPerMonthUsdc !== 'number' || !(x.maxPerMonthUsdc > 0)) errors.push('maxPerMonthUsdc must be positive')
    else if (typeof x.amountUsdc === 'number' && x.maxPerMonthUsdc < x.amountUsdc) errors.push('maxPerMonthUsdc must cover at least one run')
  }
  if (x.endsAt !== undefined && Number.isNaN(Date.parse(x.endsAt))) errors.push('endsAt must be an ISO date')
  if (!Array.isArray(x.conditions)) errors.push('conditions must be a list')
  else {
    if (x.conditions.length > LIMITS.maxConditions) errors.push(`at most ${LIMITS.maxConditions} conditions`)
    for (const c of x.conditions) {
      if (!c || (c.kind !== 'skip_if_pot_up' && c.kind !== 'skip_if_pot_down')) errors.push('unknown condition')
      else if (c.windowDays !== 7 && c.windowDays !== 30) errors.push('condition window must be 7 or 30 days')
      else if (typeof c.pct !== 'number' || !Number.isFinite(c.pct) || Math.abs(c.pct) > 95) errors.push('condition pct must be within ±95')
      else if (c.kind === 'skip_if_pot_up' && c.pct <= 0) errors.push('skip_if_pot_up needs a positive pct')
      else if (c.kind === 'skip_if_pot_down' && c.pct >= 0) errors.push('skip_if_pot_down needs a negative pct')
    }
  }
  return { ok: errors.length === 0, errors }
}

// ------------------------------------------------------------------------------------------------
// Schedule
// ------------------------------------------------------------------------------------------------

/** The scheduled slot (UTC) at or before `now` for this rule, or null if none yet this period. */
export function currentSlot(rule: StrategyRule, now: Date): Date {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const d = now.getUTCDate()
  const h = rule.hourUtc
  if (rule.cadence === 'daily') {
    const s = new Date(Date.UTC(y, m, d, h))
    return s <= now ? s : new Date(Date.UTC(y, m, d - 1, h))
  }
  if (rule.cadence === 'weekly') {
    const back = (now.getUTCDay() - (rule.weekday ?? 1) + 7) % 7
    const s = new Date(Date.UTC(y, m, d - back, h))
    return s <= now ? s : new Date(Date.UTC(y, m, d - back - 7, h))
  }
  const s = new Date(Date.UTC(y, m, rule.monthDay ?? 1, h))
  return s <= now ? s : new Date(Date.UTC(y, m - 1, rule.monthDay ?? 1, h))
}

/** Next slot strictly after `now`. */
export function nextSlot(rule: StrategyRule, now: Date): Date {
  const cur = currentSlot(rule, now)
  if (rule.cadence === 'daily') return new Date(cur.getTime() + 86_400_000)
  if (rule.cadence === 'weekly') return new Date(cur.getTime() + 7 * 86_400_000)
  return new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, rule.monthDay ?? 1, rule.hourUtc))
}

export interface RunRecord {
  /** Scheduled slot this run belongs to (ISO). */
  slot: string
  status: 'executed' | 'skipped' | 'failed'
  amountUsdc: number
  at: string
}

export interface DueResult {
  due: boolean
  slot: string
  reason: string
}

/**
 * Is a run due now? One attempt per slot: a slot that already has a record (executed, skipped or
 * failed) is never retried automatically, so a failing check can never turn into a buy loop.
 */
export function isDue(rule: StrategyRule, runs: RunRecord[], now: Date, createdAt: Date): DueResult {
  const slot = currentSlot(rule, now)
  const iso = slot.toISOString()
  if (rule.endsAt && now > new Date(rule.endsAt)) return { due: false, slot: iso, reason: 'strategy ended' }
  if (slot < createdAt) return { due: false, slot: iso, reason: 'first slot is after the strategy was created' }
  if (runs.some((r) => r.slot === iso)) return { due: false, slot: iso, reason: 'this slot already ran' }
  // Missed slots older than one period are not caught up: only the current slot can run.
  return { due: true, slot: iso, reason: 'scheduled slot reached' }
}

export interface Budget {
  spentTotal: number
  spentThisMonth: number
  remainingTotal: number
  remainingThisMonth: number | null
  /** What this run may spend after both caps: 0 means skip. */
  allowedThisRun: number
}

/** Spend accounting from the run history. Only executed runs count. */
export function budget(rule: StrategyRule, runs: RunRecord[], now: Date): Budget {
  const executed = runs.filter((r) => r.status === 'executed')
  const spentTotal = round6(executed.reduce((s, r) => s + r.amountUsdc, 0))
  const monthKey = (d: Date) => `${d.getUTCFullYear()}-${d.getUTCMonth()}`
  const spentThisMonth = round6(executed.filter((r) => monthKey(new Date(r.slot)) === monthKey(now)).reduce((s, r) => s + r.amountUsdc, 0))
  const remainingTotal = round6(Math.max(0, rule.totalCapUsdc - spentTotal))
  const remainingThisMonth = rule.maxPerMonthUsdc === undefined ? null : round6(Math.max(0, rule.maxPerMonthUsdc - spentThisMonth))
  const caps = [rule.amountUsdc, remainingTotal, ...(remainingThisMonth === null ? [] : [remainingThisMonth])]
  const allowed = Math.min(...caps)
  // A partial run below the pot minimum is skipped, never rounded up.
  return { spentTotal, spentThisMonth, remainingTotal, remainingThisMonth, allowedThisRun: allowed >= LIMITS.minRunUsdc ? allowed : 0 }
}

export function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

/** Plain-English summary of a rule, used in the preview and the on-chain memo. No advice in it. */
export function describeRule(rule: StrategyRule, potLabel = 'the pot'): string {
  const when =
    rule.cadence === 'daily'
      ? `every day at ${pad(rule.hourUtc)}:00 UTC`
      : rule.cadence === 'weekly'
        ? `every ${WEEKDAYS[rule.weekday ?? 1]} at ${pad(rule.hourUtc)}:00 UTC`
        : `on day ${rule.monthDay} of every month at ${pad(rule.hourUtc)}:00 UTC`
  const parts = [`Deposit ${rule.amountUsdc} USDC into ${potLabel} ${when}.`]
  if (rule.maxPerMonthUsdc !== undefined) parts.push(`No more than ${rule.maxPerMonthUsdc} USDC per month.`)
  parts.push(`Stop after ${rule.totalCapUsdc} USDC in total.`)
  if (rule.endsAt) parts.push(`Stop on ${rule.endsAt.slice(0, 10)}.`)
  for (const c of rule.conditions) {
    parts.push(
      c.kind === 'skip_if_pot_up'
        ? `Skip a run if the pot is up more than ${c.pct}% over ${c.windowDays} days.`
        : `Skip a run if the pot is down more than ${Math.abs(c.pct)}% over ${c.windowDays} days.`,
    )
  }
  return parts.join(' ')
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}

/** Canonical JSON (sorted keys) so the same rule always hashes the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v)
}
