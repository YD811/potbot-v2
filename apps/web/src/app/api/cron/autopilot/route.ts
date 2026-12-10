import { NextRequest, NextResponse } from 'next/server'
import { hasAgent } from '@/lib/autopilot/agent.server'
import { runStrategy } from '@/lib/autopilot/runner.server'
import { activeStrategies } from '@/lib/autopilot/store.server'

/**
 * GET /api/cron/autopilot — Vercel cron, every 5 minutes: run every Autopilot strategy whose slot
 * is due. Idempotent: each slot is claimed once (unique key), so extra invocations do nothing.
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
  if (!hasAgent()) return NextResponse.json({ ok: true, skipped: 'agent not configured' })
  try {
    const now = new Date()
    const out = []
    // Sequential: runs share the operator's price writes and the master's fee balance.
    for (const s of await activeStrategies()) out.push(await runStrategy(s, now))
    return NextResponse.json({ ok: true, at: now.toISOString(), runs: out.filter((o) => o.status !== 'not_due') })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
