import { NextResponse } from 'next/server'
import { PublicKey } from '@solana/web3.js'
import { listRuns, listStrategies, toRunRecords } from '@/lib/autopilot/store.server'
import { budget, describeRule, nextSlot } from '@/lib/autopilot/strategy'
import { readAllowance } from '@/lib/autopilot/tx.server'
import { operatorConnection } from '@/lib/pot-index/operator.server'

/** GET /api/autopilot/strategies?owner=<wallet> — the person's strategies, runs and on-chain allowance. */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const owner = new PublicKey(new URL(req.url).searchParams.get('owner') ?? '').toBase58()
    const now = new Date()
    const [rows, allowance] = await Promise.all([listStrategies(owner), readAllowance(operatorConnection(), new PublicKey(owner))])
    const strategies = await Promise.all(
      rows.map(async (s) => {
        const runs = await listRuns(s.id, 50)
        return {
          ...s,
          description: describeRule(s.rule),
          nextRun: s.status === 'active' ? nextSlot(s.rule, now).toISOString() : null,
          budget: budget(s.rule, toRunRecords(runs), now),
          onChainActive: allowance.delegate === s.agent,
          runs,
        }
      }),
    )
    return NextResponse.json({ owner, allowance, strategies })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}
