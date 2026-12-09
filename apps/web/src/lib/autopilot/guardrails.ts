/**
 * Guardrails for the Autopilot Copilot. PotBot informs; it does not advise.
 *
 * Three layers, all deterministic and unit-tested:
 *  1. classifyRequest: requests for advice, forecasts, yield or "what should I buy" are answered
 *     with a fixed refusal plus what the Copilot CAN show instead. The LLM never sees them.
 *  2. checkAnswer: every number in an LLM answer must exist in the facts the tools returned
 *     (or in the person's own rule). Unknown numbers, advice phrasing, promises and banned
 *     names fail the answer, and the caller falls back to the template answer built from facts.
 *  3. Fixed disclaimer on every surface.
 */
import type { Fact } from './checks'

export const DISCLAIMER =
  'PotBot Autopilot runs the rule you wrote and explains data. It is not financial advice, does not recommend assets, amounts or timing, and does not promise returns. Crypto and tokenized assets can lose value. Data by CoinGecko.'

export type RequestKind = 'ok' | 'advice' | 'forecast' | 'yield' | 'off_topic_trade'

const PATTERNS: Array<{ kind: RequestKind; re: RegExp }> = [
  // Advice: what to buy/sell/hold, how much to put in, is it a good investment.
  {
    kind: 'advice',
    re: /\b(should\s+i|shall\s+i|do\s+you\s+recommend|recommend(ation)?s?|advice|advise|is\s+it\s+(a\s+)?(good|bad|smart|safe)\s+(time|idea|investment|buy)|worth\s+(buying|it)|good\s+investment|best\s+(pot|token|coin|asset|time)|(which|what)\s+(pot|token|coin|asset)?\s*(is|are)\s+(the\s+)?best|which\s+(pot|token|coin)\s+(to|should)|how\s+much\s+(should|to)\s+(i\s+)?(invest|put|buy|deposit)|buy\s+or\s+sell|sell\s+or\s+hold|all[\s-]?in)\b/i,
  },
  {
    kind: 'advice',
    re: /(стоит\s+ли|посоветуй|совет|рекоменд|что\s+(лучше\s+)?купить|сколько\s+(мне\s+)?(вложить|инвестировать|купить)|покупать\s+или|продавать\s+или|выгодно\s+ли)/iu,
  },
  // Forecasts.
  {
    kind: 'forecast',
    re: /\b(will\s+(?:\S+\s+){0,3}(go\s+(up|down)|rise|pump|dump|fall|drop|recover|rebound|bounce|reach|hit|crash|moon)|price\s+(target|prediction|forecast)|predict(ion)?|forecast|going\s+to\s+(pump|moon|dump|crash)|moon|next\s+(week|month|year)\s+price)\b/i,
  },
  { kind: 'forecast', re: /(прогноз|вырастет\s+ли|упадёт\s+ли|упадет\s+ли|будет\s+ли\s+расти|куда\s+пойд[её]т)/iu },
  // Yield / returns: not a current PotBot feature, never promised.
  { kind: 'yield', re: /\b(apy|apr|yield|passive\s+income|guaranteed|returns?\s+(will|can)\s+i|how\s+much\s+(will|can)\s+i\s+(make|earn)|profit\s+(will|can))\b/i },
  { kind: 'yield', re: /(доходност|сколько\s+(я\s+)?заработа|пассивн\p{L}+\s+доход|гарантир)/iu },
  // Asking the agent to trade outside the person's rule.
  { kind: 'off_topic_trade', re: /\b(buy|sell|swap|trade|ape)\s+(it\s+)?(for\s+me|now|right\s+now|everything|all)\b|\b(leverage|long|short)\s+\d*x?\b/i },
]

export function classifyRequest(text: string): RequestKind {
  for (const p of PATTERNS) if (p.re.test(text)) return p.kind
  return 'ok'
}

export const REFUSALS: Record<Exclude<RequestKind, 'ok'>, string> = {
  advice:
    "I can't tell you what to buy, sell or hold, or how much to put in. That's your call. I can show you what's in the pot, how each leg moved according to CoinGecko, what your rule did and why, and how entry and exit work.",
  forecast:
    "I don't make price predictions. I can show you how the pot and each leg moved over 24h, 7d and 30d according to CoinGecko, and what your rule would do under its conditions.",
  yield:
    "PotBot doesn't offer yield, and I can't estimate returns. A pot holds the assets you see, and its value moves with their prices. I can show past price changes from CoinGecko, which say nothing about the future.",
  off_topic_trade:
    "I only run the rule you set up, within its limits. I can't place other trades. You can edit, pause or revoke your rule at any time.",
}

// ------------------------------------------------------------------------------------------------
// Answer check
// ------------------------------------------------------------------------------------------------

const BANNED: RegExp[] = [
  /\bdrift\b/i, // never mentioned (project rule)
  /\b(you\s+should|i\s+(would\s+)?recommend|i\s+suggest|consider\s+(buying|selling|adding|increasing)|good\s+time\s+to|great\s+(entry|opportunity)|buy\s+the\s+dip|don'?t\s+miss)\b/i,
  /\b(guaranteed?|risk[\s-]?free|can'?t\s+lose|will\s+(go\s+up|rise|recover|pump|moon)|to\s+the\s+moon)\b/i,
  /\b(apy|apr|yield|passive\s+income)\b/i,
  /(тебе\s+стоит|рекомендую|советую|гарантир|доходност)/iu,
]

export interface AnswerCheck {
  ok: boolean
  problems: string[]
}

/** Numbers as written in text: 1,234.5 / 12% / $3.20 / -4.1 */
export function extractNumbers(text: string): number[] {
  const out: number[] = []
  // Drop ISO dates/times and base58-looking tokens first: they are not quantities.
  const cleaned = text
    .replace(/\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?/g, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, ' ')
  const re = /[-−]?\$?\d[\d,]*(\.\d+)?/g
  for (const m of cleaned.match(re) ?? []) {
    const n = Number(m.replace(/[$,]/g, '').replace('−', '-'))
    if (Number.isFinite(n)) out.push(n)
  }
  return out
}

function matches(n: number, allowed: number[]): boolean {
  const a = Math.abs(n)
  return allowed.some((v) => {
    const b = Math.abs(v)
    if (a === b) return true
    // Accept the same number rounded for display (to 0, 1 or 2 decimals or 3 significant digits).
    for (const d of [0, 1, 2]) if (Math.abs(Number(b.toFixed(d)) - a) < 1e-9) return true
    const sig = Number(b.toPrecision(3))
    return Math.abs(sig - a) < 1e-9 || Math.abs(Number(b.toPrecision(2)) - a) < 1e-9
  })
}

/**
 * `allowed` are extra numbers the answer may use: the person's rule (amount, caps, hour, days),
 * counts the caller supplies. Small integers up to 31 are allowed as counts, days and list items.
 */
export function checkAnswer(answer: string, facts: Fact[], allowed: number[] = []): AnswerCheck {
  const problems: string[] = []
  for (const re of BANNED) if (re.test(answer)) problems.push(`banned phrasing: ${re.source.slice(0, 40)}`)
  const pool = [...facts.map((f) => f.value), ...allowed]
  for (const n of extractNumbers(answer)) {
    if (Number.isInteger(n) && Math.abs(n) <= 31) continue
    if (!matches(n, pool)) problems.push(`number not in data: ${n}`)
  }
  return { ok: problems.length === 0, problems }
}
