import { NextResponse } from 'next/server'
import { listRecentRuns } from '@/lib/autopilot/store.server'

/** GET /api/autopilot/runs — the public agent log: latest runs, what the agent checked and did, with signatures. */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const runs = await listRecentRuns(12)
    return NextResponse.json({
      runs: runs.map((r) => ({
        at: r.created_at,
        status: r.status,
        amountUsdc: Number(r.amount_usdc),
        summary: r.summary,
        signature: r.signature,
        potMint: r.pot_mint,
        owner: `${r.owner.slice(0, 4)}…${r.owner.slice(-4)}`,
      })),
    })
  } catch (e) {
    return NextResponse.json({ runs: [], error: e instanceof Error ? e.message : String(e) })
  }
}
