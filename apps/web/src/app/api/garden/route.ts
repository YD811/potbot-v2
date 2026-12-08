import { NextResponse } from 'next/server'
import { MarketDataError } from '@/lib/long-tail/coingecko.server'
import { getGarden } from '@/lib/garden/garden.server'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const garden = await getGarden()
    const summary = new URL(req.url).searchParams.get('summary') === '1'
    const body = summary
      ? {
          mode: garden.mode, observedAt: garden.observedAt, note: garden.note, warnings: garden.warnings,
          pots: garden.pots.map(p => ({ id: p.id, status: p.status, category: p.category, stage: p.stage, condition: p.condition, marketCapUsd: Math.round(p.marketCapUsd), change7d: p.change7d, change14d: p.change14d, members: p.members.length, top: p.members.slice(0, 5).map(m => m.symbol) })),
          treasury: garden.treasury ? { stage: garden.treasury.stage, condition: garden.treasury.condition, holdingsSol: Math.round(garden.treasury.holdingsSol) } : null,
        }
      : garden
    return NextResponse.json(body, {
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
