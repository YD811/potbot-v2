import { RULES, STAGES, type Condition, type StageId } from './config'

/** Raw stage for one market cap value, no hysteresis. */
export function rawStage(mcapUsd: number): StageId {
  let s: StageId = 1
  for (const st of STAGES) if (mcapUsd >= st.minUsd) s = st.id
  return s
}

/**
 * Stage with hysteresis, replayed over a daily series (oldest first).
 * Up: the next floor must hold for `stageConfirmDays` days in a row.
 * Down: market cap must sit `stageDownBuffer` below the current floor for the same number of days.
 * Deterministic: the same series always gives the same stage, so no stored state is needed.
 */
export function stageWithHysteresis(daily: number[]): StageId {
  const series = daily.filter(v => Number.isFinite(v) && v >= 0)
  if (series.length === 0) return 1
  let stage = rawStage(series[0])
  let up = 0
  let down = 0
  for (let i = 1; i < series.length; i++) {
    const v = series[i]
    const target = rawStage(v)
    const floor = STAGES[stage - 1].minUsd
    if (target > stage) {
      up++
      down = 0
      if (up >= RULES.stageConfirmDays) {
        stage = target
        up = 0
      }
    } else if (target < stage && v < floor * (1 - RULES.stageDownBuffer)) {
      down++
      up = 0
      if (down >= RULES.stageConfirmDays) {
        stage = target
        down = 0
      }
    } else {
      up = 0
      down = 0
    }
  }
  return stage
}

/** Progress from the current stage floor to the next one, 0..1 (1 for the last stage). */
export function stageProgress(stage: StageId, mcapUsd: number): number {
  if (stage === 6) return 1
  const lo = STAGES[stage - 1].minUsd
  const hi = STAGES[stage].minUsd
  return Math.max(0, Math.min(1, (mcapUsd - lo) / (hi - lo)))
}

/** First matching rule wins: wilting, rising fast, frozen, healthy. Changes are fractions (0.1 = +10%). */
export function conditionFor(change7d: number | null, change14d: number | null): { condition: Condition; reason: string } {
  const p = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
  if (change7d !== null && change7d <= RULES.wiltingAt7d) {
    return { condition: 'wilting', reason: `Market cap ${p(change7d)} in 7 days (wilting at ${p(RULES.wiltingAt7d)} or worse).` }
  }
  if (change7d !== null && change7d >= RULES.risingAt7d) {
    return { condition: 'rising', reason: `Market cap ${p(change7d)} in 7 days (rising fast from ${p(RULES.risingAt7d)}).` }
  }
  if (change14d !== null && Math.abs(change14d) < RULES.frozenBand14d) {
    return { condition: 'frozen', reason: `Market cap ${p(change14d)} in 14 days: it has stopped growing (frozen inside ±${RULES.frozenBand14d * 100}%).` }
  }
  if (change7d === null && change14d === null) return { condition: 'healthy', reason: 'Not enough history yet to judge momentum.' }
  return { condition: 'healthy', reason: `Market cap ${change7d !== null ? p(change7d) : 'n/a'} in 7 days, ${change14d !== null ? p(change14d) : 'n/a'} in 14 days.` }
}

/** Caps each weight at `cap` of the total, redistributing the excess to the others. Returns normalized weights. */
export function capWeights(values: number[], cap: number = RULES.tokenWeightCap): number[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0)
  if (total <= 0) return values.map(() => 0)
  let w = values.map(v => Math.max(0, v) / total)
  if (cap * w.length < 1) return w.map(() => 1 / w.length)
  for (let pass = 0; pass < 20; pass++) {
    const over = w.map(x => x > cap + 1e-12)
    if (!over.some(Boolean)) break
    const excess = w.reduce((a, x, i) => a + (over[i] ? x - cap : 0), 0)
    const freeSum = w.reduce((a, x, i) => a + (over[i] ? 0 : x), 0)
    w = w.map((x, i) => (over[i] ? cap : freeSum > 0 ? x + (excess * x) / freeSum : x))
  }
  return w
}

/** Weighted change of the Pot from per-token changes, with capped market cap weights. Ignores tokens without data. */
export function weightedChange(mcaps: number[], changes: (number | null)[]): number | null {
  const idx = changes.map((c, i) => (c === null || !Number.isFinite(c) ? -1 : i)).filter(i => i >= 0)
  if (idx.length === 0) return null
  const w = capWeights(idx.map(i => mcaps[i]))
  return idx.reduce((a, i, k) => a + w[k] * (changes[i] as number), 0)
}

/**
 * Daily Pot market cap for the last days, from each token's current market cap and its 7-day price sparkline
 * (hourly). Assumes constant supply over the window, which the README states.
 */
export function dailyPotSeries(tokens: { marketCapUsd: number; sparkline: number[] | null }[], days = 7): number[] {
  const out: number[] = []
  for (let d = days; d >= 0; d--) {
    let sum = 0
    for (const t of tokens) {
      const s = t.sparkline
      if (!s || s.length < 2) {
        sum += t.marketCapUsd
        continue
      }
      const last = s[s.length - 1]
      const step = (s.length - 1) / days
      const at = s[Math.max(0, Math.round(s.length - 1 - d * step))]
      sum += last > 0 && at > 0 ? (t.marketCapUsd * at) / last : t.marketCapUsd
    }
    out.push(sum)
  }
  return out
}

export function plantImage(stage: StageId, condition: Condition, available: ReadonlySet<string>): { src: string; effect: Condition | null } {
  const exact = `stage-${stage}-${condition}`
  if (available.has(exact)) return { src: `/garden-v1/${exact}.webp`, effect: null }
  // Missing art: healthy plant of the same size plus a CSS effect for the condition.
  return { src: `/garden-v1/stage-${stage}-healthy.webp`, effect: condition === 'healthy' ? null : condition }
}

/** Art files present in public/garden-v1 (update when new art lands). */
export const AVAILABLE_ART: ReadonlySet<string> = new Set([
  'stage-1-healthy', 'stage-2-healthy', 'stage-3-healthy', 'stage-4-healthy', 'stage-5-healthy', 'stage-6-healthy',
  'stage-4-rising', 'stage-4-frozen', 'stage-4-wilting',
])
