import { NextRequest, NextResponse } from 'next/server'
import { discoverAsset, MarketDataError } from '../../../../lib/long-tail/coingecko.server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  // Enable only in a controlled preview until gateway rate limiting is configured.
  if (process.env.LONG_TAIL_API_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Asset discovery disabled' }, { status: 503 })
  }
  const mint = request.nextUrl.searchParams.get('mint')
  if (!mint || mint.length > 44) {
    return NextResponse.json({ error: 'Provide a Solana mint address' }, { status: 400 })
  }
  try {
    return NextResponse.json(await discoverAsset(mint), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    const status = error instanceof MarketDataError ? error.status : 500
    const message = error instanceof MarketDataError ? error.message : 'Asset discovery failed'
    return NextResponse.json({ error: message }, { status })
  }
}
