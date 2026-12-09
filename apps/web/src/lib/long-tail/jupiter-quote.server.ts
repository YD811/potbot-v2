import 'server-only'
import { normalizeMint } from './coingecko.server'

/**
 * Read-only Jupiter quote: USDC in, basket asset out, for the simulated leg size.
 * /order without a taker returns a route and price impact but no transaction, so nothing can be signed or sent.
 */
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const ORDER_URL = 'https://api.jup.ag/swap/v2/order'
export const QUOTE_TIMEOUT_MS = 8_000
export const MAX_QUOTE_CENTS = 10_000_000_00n // $10M per leg

export class QuoteError extends Error {
  constructor(public readonly status: number, message: string, public readonly retryAfterSeconds?: number) { super(message) }
}

export type LegQuote = {
  source: 'jupiter-swap-v2-order'
  inputMint: string
  outputMint: string
  inAmountUsdcAtomic: string
  outAmountAtomic: string
  /** Fraction, e.g. 0.0004 = 0.04% */
  priceImpact: number | null
  routeLabels: string[]
  quotedAt: string
}

type Rec = Record<string, unknown>
const o = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {})

export function parseOrder(body: unknown, outputMint: string, inAtomic: string, quotedAt: string): LegQuote {
  const b = o(body)
  const out = typeof b.outAmount === 'string' && /^\d+$/.test(b.outAmount) ? b.outAmount : null
  if (!out || out === '0') throw new QuoteError(502, 'Jupiter returned no output amount')
  if (b.outputMint !== undefined && b.outputMint !== outputMint) throw new QuoteError(502, 'Jupiter quote mint mismatch')
  if (b.transaction !== undefined && b.transaction !== null) throw new QuoteError(502, 'Unexpected transaction in read-only quote')
  const impactRaw = Number(b.priceImpactPct)
  const labels = Array.isArray(b.routePlan)
    ? [...new Set(b.routePlan.map(s => o(o(s).swapInfo).label).filter((l): l is string => typeof l === 'string' && l.length > 0))]
    : []
  return {
    source: 'jupiter-swap-v2-order',
    inputMint: USDC_MINT,
    outputMint,
    inAmountUsdcAtomic: inAtomic,
    outAmountAtomic: out,
    priceImpact: Number.isFinite(impactRaw) ? Math.abs(impactRaw) : null,
    routeLabels: labels,
    quotedAt,
  }
}

export async function quoteLeg(mintInput: string, usdCents: bigint, fetchImpl: typeof fetch = fetch): Promise<LegQuote> {
  const mint = normalizeMint(mintInput)
  if (mint === USDC_MINT) throw new QuoteError(400, 'USDC leg needs no swap')
  if (usdCents <= 0n || usdCents > MAX_QUOTE_CENTS) throw new QuoteError(400, 'Leg amount out of range')
  const inAtomic = (usdCents * 10_000n).toString() // cents -> USDC 6 decimals
  const q = new URLSearchParams({ inputMint: USDC_MINT, outputMint: mint, amount: inAtomic })
  const headers: Record<string, string> = { accept: 'application/json' }
  if (process.env.JUPITER_API_KEY) headers['x-api-key'] = process.env.JUPITER_API_KEY
  let res: Response
  try {
    res = await fetchImpl(`${ORDER_URL}?${q}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(QUOTE_TIMEOUT_MS) })
  } catch (e) {
    const t = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    throw new QuoteError(504, t ? 'Jupiter did not respond in time' : 'Jupiter is unreachable')
  }
  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after'))
    throw new QuoteError(429, 'Jupiter rate limit reached, retry shortly', Number.isFinite(ra) && ra > 0 ? ra : 10)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = typeof o(body).error === 'string' ? String(o(body).error) : `HTTP ${res.status}`
    throw new QuoteError(res.status === 400 || res.status === 404 ? 422 : 502, `No Jupiter route: ${msg}`.slice(0, 200))
  }
  return parseOrder(body, mint, inAtomic, new Date().toISOString())
}
