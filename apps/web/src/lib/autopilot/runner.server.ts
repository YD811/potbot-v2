/**
 * The agent loop. For each active strategy: is a slot due → claim it → read the pot on-chain,
 * the person's allowance and live CoinGecko data → run the checks → deposit or skip → record.
 * Every outcome (executed, skipped, failed) is written with its checks and facts, so the Copilot
 * can explain it later with the exact numbers the agent saw.
 */
import 'server-only'
import { PublicKey } from '@solana/web3.js'
import { blockedLegClaims, fetchPot } from '@/lib/pot-index/client'
import { operatorConnection, operatorKeypair } from '@/lib/pot-index/operator.server'
import { runChecks, type CheckResult } from './checks'
import { masterAgent, strategyAgent } from './agent.server'
import { potMarket } from './market.server'
import { claimSlot, finishRun, listRuns, setStatus, toRunRecords, type StrategyRow } from './store.server'
import { budget, isDue } from './strategy'
import { executeRun, readAllowance } from './tx.server'

export interface RunOutcome {
  strategyId: string
  slot: string
  status: 'executed' | 'skipped' | 'failed' | 'not_due'
  summary: string
  signature?: string
  checks?: CheckResult
}

export async function runStrategy(s: StrategyRow, now: Date, opts: { manual?: boolean } = {}): Promise<RunOutcome> {
  const history = toRunRecords(await listRuns(s.id, 500))
  let slot: string
  if (opts.manual) {
    // Manual run (owner-signed, see /api/autopilot/run): its own slot, same budget and checks.
    slot = `manual:${now.toISOString().slice(0, 16)}`
  } else {
    const due = isDue(s.rule, history, now, new Date(s.activated_at ?? s.created_at))
    if (!due.due) return { strategyId: s.id, slot: due.slot, status: 'not_due', summary: due.reason }
    slot = due.slot
  }
  const runId = await claimSlot(s.id, slot)
  if (!runId) return { strategyId: s.id, slot, status: 'not_due', summary: 'slot already claimed' }

  try {
    const connection = operatorConnection()
    const owner = new PublicKey(s.owner)
    const pot = await fetchPot(connection, new PublicKey(s.pot_mint))
    if (!pot) throw new Error('pot not found on-chain')
    const master = masterAgent()
    const agent = strategyAgent(master, s.id)
    const [allowance, blocked] = await Promise.all([readAllowance(connection, owner), blockedLegClaims(connection, pot, owner).catch(() => [])])
    if (allowance.delegate !== agent.publicKey.toBase58()) {
      // Revoked on-chain (or re-approved elsewhere): the strategy stops for good.
      await setStatus(s.id, 'revoked')
    }
    let market
    let marketError: string | null = null
    try {
      market = await potMarket(connection, pot, blocked as PublicKey[])
    } catch (e) {
      marketError = (e as Error).message
    }
    const b = budget(s.rule, history, now)
    const res = runChecks({
      rule: s.rule,
      legs: market?.legs ?? [],
      missingData: marketError ? [`all legs (${marketError})`] : market?.missing,
      potPaused: pot.paused,
      budget: b,
      now,
      wallet: { delegateOk: allowance.delegate === agent.publicKey.toBase58(), allowanceUsdc: allowance.amountUsdc, balanceUsdc: allowance.balanceUsdc },
    })
    if (res.action === 'skip') {
      await finishRun(runId, { status: 'skipped', amount_usdc: 0, summary: res.summary, checks: res.checks, facts: res.facts })
      return { strategyId: s.id, slot, status: 'skipped', summary: res.summary, checks: res }
    }
    const memo = `potbot-autopilot|${s.id.slice(0, 8)}|${slot}|${s.rule_hash.slice(0, 16)}`
    const tx = await executeRun({ connection, master, operator: operatorKeypair(), agent, pot, owner, amountUsdc: res.amountUsdc, memo })
    await finishRun(runId, { status: 'executed', amount_usdc: res.amountUsdc, summary: res.summary, checks: res.checks, facts: res.facts, signature: tx.signature, sweep_signature: tx.sweepSignature })
    return { strategyId: s.id, slot, status: 'executed', summary: res.summary, signature: tx.signature, checks: res }
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500)
    await finishRun(runId, { status: 'failed', amount_usdc: 0, summary: 'The run failed before or during the transaction. Nothing was charged unless a signature is shown.', error: msg })
    return { strategyId: s.id, slot, status: 'failed', summary: msg }
  }
}
