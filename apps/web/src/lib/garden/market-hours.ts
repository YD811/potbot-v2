/**
 * Is the US stock market (NYSE) open at a given moment? Pure: regular session 09:30 to 16:00
 * New York time, Monday to Friday, minus the holidays and early closes listed for 2026 and 2027.
 * After 2027 only weekends and session hours are known here; add the next year's dates then.
 */

/** Full-day closures, New York dates. */
export const NYSE_HOLIDAYS: ReadonlySet<string> = new Set([
  // 2026
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  // 2027
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
])

/** Days the session ends at 13:00 New York time. */
export const NYSE_EARLY_CLOSE: ReadonlySet<string> = new Set(['2026-11-27', '2026-12-24', '2027-11-26'])

const OPEN_MIN = 9 * 60 + 30
const CLOSE_MIN = 16 * 60
const EARLY_CLOSE_MIN = 13 * 60

const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })

export function newYorkParts(at: Date): { date: string; weekday: string; minutes: number } {
  const p: Record<string, string> = {}
  for (const part of NY.formatToParts(at)) p[part.type] = part.value
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: p.weekday, minutes: Number(p.hour) * 60 + Number(p.minute) }
}

export type MarketState = { open: boolean; reason: 'open' | 'weekend' | 'holiday' | 'before open' | 'after close' }

export function usMarketState(at: Date): MarketState {
  const { date, weekday, minutes } = newYorkParts(at)
  if (weekday === 'Sat' || weekday === 'Sun') return { open: false, reason: 'weekend' }
  if (NYSE_HOLIDAYS.has(date)) return { open: false, reason: 'holiday' }
  if (minutes < OPEN_MIN) return { open: false, reason: 'before open' }
  if (minutes >= (NYSE_EARLY_CLOSE.has(date) ? EARLY_CLOSE_MIN : CLOSE_MIN)) return { open: false, reason: 'after close' }
  return { open: true, reason: 'open' }
}

export const isUsMarketOpen = (at: Date): boolean => usMarketState(at).open
