import { NextRequest, NextResponse } from 'next/server'
import { discoverAsset, labMode, MarketDataError } from '@/lib/long-tail/coingecko.server'
import { createLimiter } from '@/lib/long-tail/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Each lookup costs three upstream calls in live mode (token, pools, info). 20 lookups per client per minute (60 calls) stays far
// below the Analyst plan's 500 calls/minute while one person explores a basket.
const allow = createLimiter(Number(process.env.LONG_TAIL_LOOKUPS_PER_MINUTE) || 20)

function clientKey(request: NextRequest) {
  return request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'anonymous'
}

export async function GET(request: NextRequest) {
  const mint = request.nextUrl.searchParams.get('mint')
  if (!mint || mint.length > 64) {
    return NextResponse.json({ error: 'Provide a Solana mint address' }, { status: 400 })
  }
  const gate = allow(clientKey(request))
  if (!gate.ok) {
    return NextResponse.json(
      { error: 'Too many lookups, retry shortly' },
      { status: 429, headers: { 'Retry-After': String(gate.retryAfterSeconds) } },
    )
  }
  try {
    const asset = await discoverAsset(mint)
    return NextResponse.json(asset, { headers: { 'Cache-Control': 'no-store', 'X-Long-Tail-Mode': labMode() } })
  } catch (error) {
    if (error instanceof MarketDataError) {
      const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
      if (error.retryAfterSeconds) headers['Retry-After'] = String(error.retryAfterSeconds)
      return NextResponse.json({ error: error.message, mode: labMode() }, { status: error.status, headers })
    }
    console.error('[long-tail] discovery failed', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Asset discovery failed' }, { status: 500 })
  }
}
