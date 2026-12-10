import { NextRequest, NextResponse } from 'next/server'
import { fetchAllPots } from '@/lib/pot-index/client'
import { operatorConnection } from '@/lib/pot-index/operator.server'
import { weatherForPots } from '@/lib/pot-index/weather.server'

/**
 * GET /api/pot-index/weather[?mints=a,b] — plant mood + season for POTfolios, from CoinGecko
 * 7d / 30d changes of the assets inside. Every live POTfolio by default. Empty object when
 * market data is off (no CoinGecko key on this deployment).
 */
export const runtime = 'nodejs'
export const revalidate = 0

export async function GET(req: NextRequest) {
  try {
    const want = req.nextUrl.searchParams.get('mints')?.split(',').filter(Boolean)
    const pots = (await fetchAllPots(operatorConnection())).filter((p) => p.finalized && (!want || want.includes(p.indexMint.toBase58())))
    const weather = await weatherForPots(pots)
    return NextResponse.json({ weather, at: new Date().toISOString() }, { headers: { 'cache-control': 's-maxage=300, stale-while-revalidate=600' } })
  } catch (e) {
    return NextResponse.json({ weather: {}, error: e instanceof Error ? e.message : String(e) }, { status: 200 })
  }
}
