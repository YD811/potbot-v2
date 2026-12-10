import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { PublicKey, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { masterAgent, strategyAgent } from '@/lib/autopilot/agent.server'
import { insertStrategy, ruleHash } from '@/lib/autopilot/store.server'
import { validateRule, type StrategyRule } from '@/lib/autopilot/strategy'
import { approveInstructions } from '@/lib/autopilot/tx.server'
import { fetchPot } from '@/lib/pot-index/client'
import { assertDevnet, operatorConnection } from '@/lib/pot-index/operator.server'

/**
 * POST /api/autopilot/prepare { owner, rule, sourceText? }
 * Validates the rule, creates a pending strategy with its own agent address and returns the one
 * transaction the person signs: SPL approve (agent, total cap) + memo with the rule hash.
 */
export const runtime = 'nodejs'

export async function POST(req: Request) {
  try {
    assertDevnet()
    const b = (await req.json()) as { owner?: string; rule?: StrategyRule; sourceText?: string }
    const owner = new PublicKey(b.owner ?? '')
    const v = validateRule(b.rule)
    if (!v.ok) return NextResponse.json({ error: 'invalid rule', details: v.errors }, { status: 400 })
    const rule = b.rule as StrategyRule
    const connection = operatorConnection()
    const pot = await fetchPot(connection, new PublicKey(rule.potMint))
    if (!pot || !pot.finalized) return NextResponse.json({ error: 'pot not found or not open' }, { status: 404 })
    const id = crypto.randomUUID()
    const agent = strategyAgent(masterAgent(), id).publicKey
    const hash = ruleHash(rule)
    await insertStrategy({ id, owner: owner.toBase58(), pot_mint: rule.potMint, rule, rule_hash: hash, agent: agent.toBase58(), source_text: (b.sourceText ?? '').slice(0, 1000) || null })
    const memo = `potbot-autopilot|approve|${id.slice(0, 8)}|${hash.slice(0, 16)}`
    const bh = await connection.getLatestBlockhash('confirmed')
    const tx = new VersionedTransaction(
      new TransactionMessage({ payerKey: owner, recentBlockhash: bh.blockhash, instructions: approveInstructions(owner, agent, rule.totalCapUsdc, memo) }).compileToV0Message(),
    )
    return NextResponse.json({ strategyId: id, agent: agent.toBase58(), ruleHash: hash, memo, tx: Buffer.from(tx.serialize()).toString('base64') })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}
