import { NextRequest, NextResponse } from 'next/server'
import { runKeeper, seedPot } from '@/lib/pot-index/keeper.server'

/**
 * GET /api/cron/potfolio-keeper — Vercel cron, every 5 minutes (devnet): buy the basket with any
 * USDC a deposit left in a POTfolio's cash vault. See lib/pot-index/keeper.server.ts.
 *
 *   ?mint=<index mint>[,<mint>]        only these Pots
 *   ?seed=<index mint>&amount=<usdc>   devnet demo liquidity (operator deposits test USDC, then buys)
 *
 * Production: Bearer CRON_SECRET (Vercel sends it on cron calls). Preview: open, it sits behind
 * Vercel Authentication and only touches devnet test tokens.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  const prod = process.env.VERCEL_ENV === 'production'
  if (prod && process.env.CRON_SECRET && auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (!process.env.POT_INDEX_FAUCET_KEYPAIR) return NextResponse.json({ ok: true, skipped: 'operator not configured' })
  const q = req.nextUrl.searchParams
  try {
    const seed = q.get('seed')
    if (seed) {
      const r = await seedPot(seed, Number(q.get('amount') ?? 0))
      return NextResponse.json({ ok: true, seeded: seed, ...r, at: new Date().toISOString() })
    }
    const mints = q.get('mint')?.split(',').filter(Boolean)
    const pots = await runKeeper({ mints })
    return NextResponse.json({ ok: true, pots, at: new Date().toISOString() })
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    console.error('[potfolio keeper] failed', m.slice(0, 600))
    return NextResponse.json({ error: m }, { status: 500 })
  }
}
