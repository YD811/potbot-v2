import { NextResponse } from 'next/server'
import { PublicKey } from '@solana/web3.js'
import { getStrategy, setStatus } from '@/lib/autopilot/store.server'
import { readAllowance } from '@/lib/autopilot/tx.server'
import { operatorConnection } from '@/lib/pot-index/operator.server'

/**
 * POST /api/autopilot/revoke { strategyId, signature }
 * The person revokes the allowance in their wallet (SPL revoke, built client-side). The chain is
 * the source of truth: we mark the strategy revoked once the agent is no longer the delegate.
 */
export const runtime = 'nodejs'

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { strategyId?: string; signature?: string }
    const s = await getStrategy(String(b.strategyId))
    if (!s) return NextResponse.json({ error: 'strategy not found' }, { status: 404 })
    const a = await readAllowance(operatorConnection(), new PublicKey(s.owner))
    if (a.delegate === s.agent) return NextResponse.json({ error: 'the agent is still the delegate on-chain' }, { status: 409 })
    await setStatus(s.id, 'revoked', { revoke_sig: b.signature ? String(b.signature) : null })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}
