import { NextResponse } from 'next/server'
import { MarketDataError } from '@/lib/long-tail/coingecko.server'
import { getGarden } from '@/lib/garden/garden.server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const garden = await getGarden()
    return NextResponse.json(garden, {
      headers: { 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=3600', 'X-Garden-Mode': garden.mode },
    })
  } catch (e) {
    const status = e instanceof MarketDataError ? e.status : 500
    const message = e instanceof MarketDataError ? e.message : 'Garden is unavailable right now'
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
    if (e instanceof MarketDataError && e.retryAfterSeconds) headers['Retry-After'] = String(e.retryAfterSeconds)
    return NextResponse.json({ error: message }, { status, headers })
  }
}
