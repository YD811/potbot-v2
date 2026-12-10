import { NextResponse } from 'next/server'
import { MarketDataError } from '@/lib/long-tail/coingecko.server'
import { getGarden } from '@/lib/garden/garden.server'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const garden = await getGarden()
    const params = new URL(req.url).searchParams
    const summary = params.get('summary') === '1'
    const r4 = (v: number | null) => (v === null ? null : Math.round(v * 1e4) / 1e4)
    const body = params.get('compact') === '1'
      ? {
          ...garden,
          pots: garden.pots.map(p => ({
            ...p, change7d: r4(p.change7d), change14d: r4(p.change14d), progress: r4(p.progress), marketCapUsd: Math.round(p.marketCapUsd),
            daily: p.daily.map(Math.round),
            members: p.members.slice(0, 8).map(m => ({ ...m, marketCapUsd: Math.round(m.marketCapUsd), volume24hUsd: Math.round(m.volume24hUsd), change7d: r4(m.change7d), change14d: r4(m.change14d), image: m.image })),
          })),
        }
      : summary
      ? {
          mode: garden.mode, observedAt: garden.observedAt, note: garden.note, warnings: garden.warnings, climate: garden.climate ?? null,
          hybrid: (garden.hybrid ?? []).map(h => ({ id: h.id, status: h.status, stage: h.stage, condition: h.condition, change7d: h.change7d, sleeveChange7d: h.sleeveChange7d, narrativeGap: h.narrativeGap, legs: h.legs.map(l => ({ id: l.id, symbol: l.symbol, isStock: l.isStock, weightBps: l.weightBps })) })),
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
