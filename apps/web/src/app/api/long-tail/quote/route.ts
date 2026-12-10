import { NextRequest, NextResponse } from 'next/server'
import { quoteLeg, QuoteError } from '@/lib/long-tail/jupiter-quote.server'
import { MarketDataError } from '@/lib/long-tail/coingecko.server'
import { createLimiter } from '@/lib/long-tail/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// One basket check = up to 5 quotes.
const allow = createLimiter(30)

export async function GET(request: NextRequest) {
  const mint = request.nextUrl.searchParams.get('mint') ?? ''
  const cents = request.nextUrl.searchParams.get('usdCents') ?? ''
  if (!mint || mint.length > 64 || !/^\d{1,12}$/.test(cents)) {
    return NextResponse.json({ error: 'Provide mint and usdCents' }, { status: 400 })
  }
  const key = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'anonymous'
  const gate = allow(key)
  if (!gate.ok) return NextResponse.json({ error: 'Too many quote checks, retry shortly' }, { status: 429, headers: { 'Retry-After': String(gate.retryAfterSeconds) } })
  try {
    return NextResponse.json(await quoteLeg(mint, BigInt(cents)), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    if (e instanceof QuoteError || e instanceof MarketDataError) {
      const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
      if (e.retryAfterSeconds) headers['Retry-After'] = String(e.retryAfterSeconds)
      return NextResponse.json({ error: e.message }, { status: e.status, headers })
    }
    console.error('[long-tail] quote failed', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Quote failed' }, { status: 500 })
  }
}
