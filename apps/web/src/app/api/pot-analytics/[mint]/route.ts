import { NextResponse } from 'next/server'
import { PublicKey } from '@solana/web3.js'
import { potAnalytics, PotNotFound } from '@/lib/pot-analytics/analytics.server'
import { createLimiter } from '@/lib/long-tail/rate-limit'

/**
 * GET /api/pot-analytics/<index mint>
 * On-chain basket per index token + CoinGecko market data, 90-day history and per-leg growth
 * attribution. Wallet-specific numbers are computed in the browser from the wallet's own events.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const allow = createLimiter(30)

export async function GET(req: Request, ctx: { params: Promise<{ mint: string }> }) {
  const params = await ctx.params
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon'
  const gate = allow(ip)
  if (!gate.ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: { 'retry-after': String(gate.retryAfterSeconds) } })
  let mint: string
  try {
    mint = new PublicKey(params.mint).toBase58()
  } catch {
    return NextResponse.json({ error: 'Invalid mint' }, { status: 400 })
  }
  try {
    const data = await potAnalytics(mint)
    return NextResponse.json(data, { headers: { 'cache-control': 's-maxage=60, stale-while-revalidate=300' } })
  } catch (e) {
    if (e instanceof PotNotFound) return NextResponse.json({ error: e.message }, { status: 404 })
    return NextResponse.json({ error: 'Analytics unavailable' }, { status: 502 })
  }
}
