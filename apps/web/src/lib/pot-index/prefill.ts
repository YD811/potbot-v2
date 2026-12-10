/**
 * Prefill of the create form from a link:
 *   /portfolios/new?name=AI Garden&legs=SOL:50,BTC:30,ETH:20
 * Pure, so the page and the Garden "Make this a POTfolio" link share one format.
 */

export const MAX_LEGS = 5
export const MAX_NAME = 32

/** Ticker from the name: initials for multi-word names, first letters for one word. */
export function suggestSymbol(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const letters = words.length >= 2 ? words.map((w) => w[0]) : [...words[0].slice(0, 4)]
  return letters.join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
}

export type Prefill = {
  name: string
  symbol: string
  /** Registered legs in link order, whole percent each. */
  legs: { symbol: string; weight: number }[]
  /** Symbols from the link that were left out, with the reason shown to the user. */
  skipped: { symbol: string; reason: 'not registered' | 'repeated' | 'bad weight' | 'over the limit' }[]
  /** Sum of the kept weights. The form still requires exactly 100. */
  total: number
}

/**
 * Reads `name` and `legs` from a query string. Returns null when there is nothing to prefill.
 * Only symbols in `registered` are kept; nothing is rescaled, so a link with a skipped leg leaves
 * the total below 100 and the form asks the user to fix it.
 */
export function parsePrefill(search: string | URLSearchParams, registered: Iterable<string>): Prefill | null {
  const q = typeof search === 'string' ? new URLSearchParams(search) : search
  const rawName = (q.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
  const rawLegs = (q.get('legs') ?? '').trim()
  if (!rawName && !rawLegs) return null
  const known = new Map<string, string>()
  for (const s of registered) known.set(s.toUpperCase(), s)
  const legs: Prefill['legs'] = []
  const skipped: Prefill['skipped'] = []
  for (const part of rawLegs.split(',')) {
    if (!part.trim()) continue
    const [symRaw, wRaw = ''] = part.split(':')
    const sym = symRaw.trim().toUpperCase().slice(0, 16)
    if (!sym) continue
    const symbol = known.get(sym)
    const weight = Number(wRaw.trim())
    if (!symbol) skipped.push({ symbol: sym, reason: 'not registered' })
    else if (legs.some((l) => l.symbol === symbol)) skipped.push({ symbol: sym, reason: 'repeated' })
    else if (!/^\d{1,3}$/.test(wRaw.trim()) || weight < 1 || weight > 100) skipped.push({ symbol: sym, reason: 'bad weight' })
    else if (legs.length >= MAX_LEGS) skipped.push({ symbol: sym, reason: 'over the limit' })
    else legs.push({ symbol, weight })
  }
  return { name: rawName, symbol: suggestSymbol(rawName), legs, skipped, total: legs.reduce((a, l) => a + l.weight, 0) }
}

/** The link for a prefilled create form. Weights are written as given. */
export function prefillHref(name: string, legs: { symbol: string; weight: number }[]): string {
  const q = new URLSearchParams({ name, legs: legs.map((l) => `${l.symbol}:${l.weight}`).join(',') })
  return `/portfolios/new?${q.toString()}`
}

/** Whole percents that sum to exactly 100, each at least 1 (largest remainder). */
export function wholePercents(shares: number[]): number[] {
  const sum = shares.reduce((a, b) => a + b, 0)
  if (shares.length === 0 || !(sum > 0)) return []
  const raw = shares.map((s) => (s / sum) * 100)
  const out = raw.map((r) => Math.max(1, Math.floor(r)))
  let diff = 100 - out.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac)
  for (let k = 0; diff > 0; k++, diff--) out[order[k % order.length].i]++
  // Floors raised to 1 can overshoot: take the excess from the largest legs.
  while (diff < 0) {
    const big = out.indexOf(Math.max(...out))
    out[big]--
    diff++
  }
  return out
}
