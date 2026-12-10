import { NextResponse } from 'next/server'
import { getStrategy, setStatus } from '@/lib/autopilot/store.server'
import { usdcMint } from '@/lib/autopilot/tx.server'
import { ata } from '@/lib/pot-index/client'
import { operatorConnection } from '@/lib/pot-index/operator.server'
import { PublicKey, type ParsedInstruction } from '@solana/web3.js'

/**
 * POST /api/autopilot/activate { strategyId, signature }
 * Turns a pending strategy on after checking the person's approve transaction on-chain: signed by
 * the owner, approve to this strategy's agent for exactly the total cap, memo with the rule hash.
 */
export const runtime = 'nodejs'

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { strategyId?: string; signature?: string }
    const s = await getStrategy(String(b.strategyId))
    if (!s) return NextResponse.json({ error: 'strategy not found' }, { status: 404 })
    if (s.status !== 'pending') return NextResponse.json({ error: `strategy is ${s.status}` }, { status: 409 })
    const connection = operatorConnection()
    const tx = await connection.getParsedTransaction(String(b.signature), { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
    if (!tx || tx.meta?.err) return NextResponse.json({ error: 'transaction not found or failed' }, { status: 400 })
    const signer = tx.transaction.message.accountKeys.find((k) => k.signer)?.pubkey.toBase58()
    if (signer !== s.owner) return NextResponse.json({ error: 'not signed by the owner' }, { status: 403 })
    const ixs = tx.transaction.message.instructions as ParsedInstruction[]
    const source = ata(new PublicKey(s.owner), usdcMint()).toBase58()
    const approve = ixs.find((ix) => ix.program === 'spl-token' && ix.parsed?.type === 'approveChecked')
    const info = approve?.parsed?.info as { source?: string; delegate?: string; tokenAmount?: { amount?: string } } | undefined
    const capBase = String(Math.round(s.rule.totalCapUsdc * 1e6))
    if (!info || info.source !== source || info.delegate !== s.agent || info.tokenAmount?.amount !== capBase) {
      return NextResponse.json({ error: 'approve does not match this strategy' }, { status: 400 })
    }
    const memo = ixs.find((ix) => ix.program === 'spl-memo')?.parsed as string | undefined
    if (!memo || !memo.includes(s.rule_hash.slice(0, 16))) return NextResponse.json({ error: 'memo with the rule hash missing' }, { status: 400 })
    await setStatus(s.id, 'active', { approve_sig: String(b.signature), activated_at: new Date().toISOString() })
    return NextResponse.json({ ok: true, strategyId: s.id })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}
