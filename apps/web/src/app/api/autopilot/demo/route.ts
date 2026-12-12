import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, LAMPORTS_PER_SOL, type TransactionInstruction } from '@solana/web3.js'
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { masterAgent, strategyAgent } from '@/lib/autopilot/agent.server'
import { runStrategy } from '@/lib/autopilot/runner.server'
import { getStrategy, insertStrategy, listStrategies, ruleHash, setStatus } from '@/lib/autopilot/store.server'
import { validateRule, type StrategyRule } from '@/lib/autopilot/strategy'
import { approveInstructions, usdcMint } from '@/lib/autopilot/tx.server'
import { fetchPot } from '@/lib/pot-index/client'
import { assertDevnet, operatorConnection, operatorKeypair } from '@/lib/pot-index/operator.server'

/**
 * GET /api/autopilot/demo?pot=<index mint>&amount=<usdc>  — previews only, devnet test tokens.
 *
 * Runs the real Autopilot path end to end for a demo wallet PotBot controls (derived from the
 * operator key, never a person's wallet): test USDC, the same SPL approve + rule-hash memo a person
 * signs, then one manual run through runStrategy (checks, deposit as the strategy agent, index
 * tokens to the owner, memo). Gives judges on-chain proof of an agent run without a wallet.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

function demoOwner(op: Keypair): Keypair {
  return Keypair.fromSeed(crypto.createHash('sha256').update(Buffer.from(op.secretKey)).update('potbot-autopilot-demo-owner').digest())
}

async function send(connection: ReturnType<typeof operatorConnection>, payer: Keypair, ixs: TransactionInstruction[], signers: Keypair[]) {
  const bh = await connection.getLatestBlockhash('confirmed')
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: bh.blockhash, instructions: ixs }).compileToV0Message())
  tx.sign([payer, ...signers.filter((s) => !s.publicKey.equals(payer.publicKey))])
  const sig = await connection.sendRawTransaction(tx.serialize(), { maxRetries: 5 })
  await connection.confirmTransaction({ signature: sig, ...bh }, 'confirmed')
  return sig
}

export async function GET(req: NextRequest) {
  if (process.env.VERCEL_ENV === 'production') return NextResponse.json({ error: 'preview only' }, { status: 404 })
  try {
    assertDevnet()
    const q = req.nextUrl.searchParams
    const potMint = new PublicKey(q.get('pot') ?? '').toBase58()
    const amount = Math.min(25, Math.max(1, Number(q.get('amount') ?? 5)))
    const connection = operatorConnection()
    const op = operatorKeypair()
    const owner = demoOwner(op)
    const pot = await fetchPot(connection, new PublicKey(potMint))
    if (!pot || !pot.finalized) return NextResponse.json({ error: 'pot not found or not open' }, { status: 404 })

    // 1. Fees and test USDC for the demo wallet (operator is the devnet USDC mint authority).
    const mint = usdcMint()
    const ownerUsdc = getAssociatedTokenAddressSync(mint, owner.publicKey)
    const master = masterAgent()
    const [lamports, masterLamports] = await Promise.all([connection.getBalance(owner.publicKey), connection.getBalance(master.publicKey)])
    const fund = [
      ...(lamports < 0.02 * LAMPORTS_PER_SOL ? [SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: owner.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL })] : []),
      // The master agent pays fees and rent for every run.
      ...(masterLamports < 0.1 * LAMPORTS_PER_SOL ? [SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: master.publicKey, lamports: 0.3 * LAMPORTS_PER_SOL })] : []),
      createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ownerUsdc, owner.publicKey, mint),
      createMintToInstruction(mint, ownerUsdc, op.publicKey, BigInt(Math.round(amount * 2 * 1e6))),
    ]
    const fundSig = await send(connection, op, fund, [])

    // 2. Reuse the active demo strategy for this POTfolio, or create one exactly like a person would.
    let s = (await listStrategies(owner.publicKey.toBase58())).find((x) => x.pot_mint === potMint && x.status === 'active') ?? null
    let approveSig: string | null = null
    if (!s) {
      const rule: StrategyRule = { version: 1, potMint, amountUsdc: amount, cadence: 'weekly', weekday: 1, hourUtc: 14, totalCapUsdc: 100, conditions: [{ kind: 'skip_if_pot_up', windowDays: 7, pct: 25 }] }
      const v = validateRule(rule)
      if (!v.ok) return NextResponse.json({ error: 'invalid rule', details: v.errors }, { status: 400 })
      const id = crypto.randomUUID()
      const agent = strategyAgent(master, id).publicKey
      const hash = ruleHash(rule)
      await insertStrategy({ id, owner: owner.publicKey.toBase58(), pot_mint: potMint, rule, rule_hash: hash, agent: agent.toBase58(), source_text: `Demo: put ${amount} USDC into $${pot.symbol} every Monday, skip a week when it is up 25% or more.` })
      approveSig = await send(connection, owner, approveInstructions(owner.publicKey, agent, rule.totalCapUsdc, `potbot-autopilot|approve|${id.slice(0, 8)}|${hash.slice(0, 16)}`), [])
      await setStatus(id, 'active', { approve_sig: approveSig, activated_at: new Date().toISOString() })
      s = await getStrategy(id)
    }
    if (!s) throw new Error('strategy not stored')

    // 3. One run through the same code path as the cron (checks, deposit as agent, memo).
    const outcome = await runStrategy(s, new Date(), { manual: true })
    return NextResponse.json({ ok: true, demoOwner: owner.publicKey.toBase58(), masterAgent: master.publicKey.toBase58(), strategyId: s.id, fundSig, approveSig, outcome })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
