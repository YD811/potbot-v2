/**
 * Pocket Garden: a personal investing tamagotchi (Long Tail hackathon, Consumer track, built from 2026-12-09).
 *
 * One plant = the holder's own position in one POTfolio pot.
 *   - Watering  = a deposit of USDC into that pot (a real on-chain `deposit`).
 *   - Growth    = how many different days the plant was watered. Amount never matters,
 *                 so putting in more money does not grow the plant faster.
 *   - Condition = what the market did to the position (value vs what was put in), or a rest
 *                 (frost) when it has not been watered for a while. Nothing is ever lost:
 *                 a plant never dies and never shrinks for a missed day.
 *   - Harvest   = an ordinary exit from the pot, any time, partial or full.
 *
 * Everything here is pure so it can be tested and replayed from chain history.
 * Separate from the 2026 Season 1 pot pet (lib/tamagotchi) and the sector Garden (lib/garden).
 */

export type GrowthStage = 1 | 2 | 3 | 4 | 5 | 6
export type Condition = 'healthy' | 'rising' | 'wilting' | 'resting'

export const DAY_S = 86_400

/** Days with at least one watering needed to reach each stage. Stage 1 = first watering. */
export const STAGES: { stage: GrowthStage; name: string; days: number }[] = [
  { stage: 1, name: 'Planted', days: 1 },
  { stage: 2, name: 'Rooted', days: 3 },
  { stage: 3, name: 'Leafy', days: 7 },
  { stage: 4, name: 'Budding', days: 14 },
  { stage: 5, name: 'Flowering', days: 30 },
  { stage: 6, name: 'Evergreen', days: 60 },
]

/** Market moves on the position, measured against what the holder put in (cost basis). */
export const RISING_PCT = 15
export const WILTING_PCT = -10

/** App-wide safety rails. The holder picks their own numbers inside these. */
export const LIMITS = {
  minCanUsdc: 1,
  maxCanUsdc: 100,
  maxWeeklyCapUsdc: 500,
  defaultCanUsdc: 5,
  defaultWeeklyCapUsdc: 25,
}

export type Schedule = 'daily' | 'weekly'
export const SCHEDULE_DAYS: Record<Schedule, number> = { daily: 1, weekly: 7 }

export interface Watering {
  /** unix seconds (block time) */
  t: number
  usdc: number
  sig?: string
}

export interface Harvest {
  t: number
  shares: number
  usdc: number
  sig?: string
}

export interface CareSettings {
  canUsdc: number
  weeklyCapUsdc: number
  schedule: Schedule
}

export const DEFAULT_CARE: CareSettings = {
  canUsdc: LIMITS.defaultCanUsdc,
  weeklyCapUsdc: LIMITS.defaultWeeklyCapUsdc,
  schedule: 'daily',
}

/** Clamp holder settings into the app limits. */
export function sanitizeCare(c: Partial<CareSettings>): CareSettings {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  const can = Math.min(LIMITS.maxCanUsdc, Math.max(LIMITS.minCanUsdc, Math.round(num(c.canUsdc, DEFAULT_CARE.canUsdc))))
  const cap = Math.min(LIMITS.maxWeeklyCapUsdc, Math.max(can, Math.round(num(c.weeklyCapUsdc, DEFAULT_CARE.weeklyCapUsdc))))
  return { canUsdc: can, weeklyCapUsdc: cap, schedule: c.schedule === 'weekly' ? 'weekly' : 'daily' }
}

/** UTC day number of a unix-second timestamp. */
export function dayOf(t: number): number {
  return Math.floor(t / DAY_S)
}

/** Distinct UTC days with a watering. */
export function wateredDays(waterings: Watering[]): number[] {
  return Array.from(new Set(waterings.map((w) => dayOf(w.t)))).sort((a, b) => a - b)
}

export function stageFor(daysWatered: number): GrowthStage | 0 {
  let s: GrowthStage | 0 = 0
  for (const st of STAGES) if (daysWatered >= st.days) s = st.stage
  return s
}

export function nextStage(daysWatered: number): { name: string; daysLeft: number; progress: number } | null {
  const cur = stageFor(daysWatered)
  const next = STAGES.find((s) => s.stage === cur + 1)
  if (!next) return null
  const from = cur === 0 ? 0 : STAGES[cur - 1].days
  const progress = Math.max(0, Math.min(1, (daysWatered - from) / (next.days - from)))
  return { name: next.name, daysLeft: next.days - daysWatered, progress }
}

export interface ConditionInput {
  costUsd: number
  valueUsd: number
  lastWaterT: number | null
  schedule: Schedule
  now: number
}

/** Change of the position vs what was put in, in percent. null when there is no position. */
export function changePct(costUsd: number, valueUsd: number): number | null {
  if (!(costUsd > 0)) return null
  return ((valueUsd - costUsd) / costUsd) * 100
}

/** A plant rests (frost) after two missed watering windows. It wakes up on the next watering. */
export function isResting(lastWaterT: number | null, schedule: Schedule, now: number): boolean {
  if (lastWaterT == null) return false
  return now - lastWaterT > 2 * SCHEDULE_DAYS[schedule] * DAY_S
}

/** First match wins: market down, market up, rest, otherwise healthy. */
export function conditionFor(i: ConditionInput): Condition {
  const pct = changePct(i.costUsd, i.valueUsd)
  if (pct != null && pct <= WILTING_PCT) return 'wilting'
  if (pct != null && pct >= RISING_PCT) return 'rising'
  if (isResting(i.lastWaterT, i.schedule, i.now)) return 'resting'
  return 'healthy'
}

export interface WaterCheck {
  ok: boolean
  reason?: string
  /** unix seconds when watering opens again (when blocked by a time rule) */
  nextAt?: number
  /** USDC still allowed in the rolling 7-day window */
  leftThisWeek: number
}

/**
 * Watering rules, written to keep pressure off:
 *   - one watering per UTC day counts, so a second one the same day is refused;
 *   - the holder's own weekly cap (rolling 7 days) is never exceeded;
 *   - the can size is the holder's choice, inside the app limits.
 */
export function canWater(waterings: Watering[], care: CareSettings, now: number, amountUsdc = care.canUsdc): WaterCheck {
  const c = sanitizeCare(care)
  const weekAgo = now - 7 * DAY_S
  const spent = waterings.filter((w) => w.t > weekAgo).reduce((s, w) => s + w.usdc, 0)
  const leftThisWeek = Math.max(0, c.weeklyCapUsdc - spent)
  if (!(amountUsdc >= LIMITS.minCanUsdc)) return { ok: false, reason: `The smallest watering is ${LIMITS.minCanUsdc} USDC.`, leftThisWeek }
  if (amountUsdc > LIMITS.maxCanUsdc) return { ok: false, reason: `The biggest can is ${LIMITS.maxCanUsdc} USDC.`, leftThisWeek }
  const today = dayOf(now)
  if (waterings.some((w) => dayOf(w.t) === today)) {
    return { ok: false, reason: 'Already watered today. Your plant is fine, come back tomorrow.', nextAt: (today + 1) * DAY_S, leftThisWeek }
  }
  if (amountUsdc > leftThisWeek) {
    const inWindow = waterings.filter((w) => w.t > weekAgo).sort((a, b) => a.t - b.t)
    const nextAt = inWindow.length ? inWindow[0].t + 7 * DAY_S : undefined
    return { ok: false, reason: `That would go over your own weekly limit of ${c.weeklyCapUsdc} USDC.`, nextAt, leftThisWeek }
  }
  return { ok: true, leftThisWeek }
}

/** Whether the next scheduled watering is due. Purely a gentle hint; nothing happens if skipped. */
export function wateringDue(lastWaterT: number | null, schedule: Schedule, now: number): boolean {
  if (lastWaterT == null) return true
  if (schedule === 'daily') return dayOf(now) > dayOf(lastWaterT)
  return now - lastWaterT >= 7 * DAY_S
}

export interface PlantState {
  stage: GrowthStage | 0
  stageName: string
  condition: Condition
  daysWatered: number
  totalWateredUsd: number
  costUsd: number
  valueUsd: number
  changePct: number | null
  lastWaterT: number | null
  due: boolean
  next: ReturnType<typeof nextStage>
  harvested: boolean
}

export interface PlantInput {
  waterings: Watering[]
  harvests: Harvest[]
  /** cost basis of shares still held (USD, includes entry fees) */
  costUsd: number
  /** current value of shares still held (USD, from CoinGecko-priced NAV) */
  valueUsd: number
  /** shares still held */
  shares: number
  schedule: Schedule
  now: number
}

export function plantState(p: PlantInput): PlantState {
  const days = wateredDays(p.waterings)
  const lastWaterT = p.waterings.length ? Math.max(...p.waterings.map((w) => w.t)) : null
  const stage = stageFor(days.length)
  const harvested = p.harvests.length > 0 && p.shares <= 1e-9
  return {
    stage,
    stageName: stage === 0 ? 'Seed' : STAGES[stage - 1].name,
    condition: harvested ? 'healthy' : conditionFor({ costUsd: p.costUsd, valueUsd: p.valueUsd, lastWaterT, schedule: p.schedule, now: p.now }),
    daysWatered: days.length,
    totalWateredUsd: p.waterings.reduce((s, w) => s + w.usdc, 0),
    costUsd: p.costUsd,
    valueUsd: p.valueUsd,
    changePct: changePct(p.costUsd, p.valueUsd),
    lastWaterT,
    due: !harvested && wateringDue(lastWaterT, p.schedule, p.now),
    next: nextStage(days.length),
    harvested,
  }
}

/** Art file for a plant. Rest uses the frost art; a seed (no watering yet) uses the empty pot. */
export function plantArt(s: Pick<PlantState, 'stage' | 'condition'>): string {
  if (s.stage === 0) return '/garden-v1/state-nodata.webp'
  const cond = s.condition === 'resting' ? 'frozen' : s.condition
  return `/garden-v1/stage-${s.stage}-${cond}.webp`
}

export const CONDITION_COPY: Record<Condition, { label: string; line: string }> = {
  healthy: { label: 'Healthy', line: 'Growing at its own pace.' },
  rising: { label: 'Thriving', line: `The assets in this pot are worth ${RISING_PCT}% or more above what you put in.` },
  wilting: { label: 'Wilting', line: `The market dipped: the assets are worth ${Math.abs(WILTING_PCT)}% or more below what you put in. This is the market, not your care.` },
  resting: { label: 'Resting', line: 'Frost: it has not been watered for a while. Nothing is lost. The next watering wakes it up.' },
}

/** Calendar of the last `n` days: true where the plant was watered. Oldest first. */
export function wateringCalendar(waterings: Watering[], now: number, n = 28): { day: number; watered: boolean }[] {
  const set = new Set(wateredDays(waterings))
  const today = dayOf(now)
  return Array.from({ length: n }, (_, i) => {
    const day = today - (n - 1 - i)
    return { day, watered: set.has(day) }
  })
}
