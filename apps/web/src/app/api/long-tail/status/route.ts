import { NextResponse } from 'next/server'
import { labStatus } from '@/lib/long-tail/coingecko.server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Tells Portfolio Lab whether it shows live CoinGecko data or the labelled snapshot. Never exposes the key. */
export function GET() {
  return NextResponse.json(labStatus(), { headers: { 'Cache-Control': 'no-store' } })
}
