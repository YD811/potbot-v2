import { NextResponse } from 'next/server'
import { getMarkets } from '@/lib/pocket-garden/coingecko.server'

export const dynamic = 'force-dynamic'

/** CoinGecko market data for every pot-index asset (Pocket Garden). Data by CoinGecko API. */
export async function GET() {
  const data = await getMarkets()
  return NextResponse.json(data, { headers: { 'cache-control': 'public, max-age=30, s-maxage=60' } })
}
