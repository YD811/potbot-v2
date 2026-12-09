import { NextResponse } from 'next/server'
import { verifyWalletSignature } from '@/lib/bag/sig'
import { runStrategy } from '@/lib/autopilot/runner.server'
import { getStrategy } from '@/lib/autopilot/store.server'

/**
 * POST /api/autopilot/run { strategyId, message, signature }
 * "Run now": the owner signs `PotBot Autopilot run <strategyId> <ISO time>` (valid 5 minutes).
 * Same budget, allowance and CoinGecko checks as a scheduled run; counts toward the caps.
 */
export const runtime = 'nodejs'
export const maxDuration = 120

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { strategyId?: string; message?: string; signature?: string }
    const s = await getStrategy(String(b.strategyId))
    if (!s) return NextResponse.json({ error: 'strategy not found' }, { status: 404 })
    if (s.status !== 'active') return NextResponse.json({ error: `strategy is ${s.status}` }, { status: 409 })
    const m = /^PotBot Autopilot run ([0-9a-f-]{36}) (\S+)$/.exec(String(b.message))
    if (!m || m[1] !== s.id) return NextResponse.json({ error: 'bad message' }, { status: 400 })
    const age = Date.now() - Date.parse(m[2])
    if (!(age >= -60_000 && age <= 5 * 60_000)) return NextResponse.json({ error: 'message expired' }, { status: 400 })
    if (!verifyWalletSignature(s.owner, String(b.message), String(b.signature))) return NextResponse.json({ error: 'bad signature' }, { status: 403 })
    return NextResponse.json(await runStrategy(s, new Date(), { manual: true }))
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
