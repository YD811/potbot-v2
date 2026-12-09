import { NextResponse } from 'next/server'
import { PublicKey } from '@solana/web3.js'
import { allowedNumbers, buildFacts, detectIntent, templateAnswer, type CopilotContext } from '@/lib/autopilot/copilot'
import { classifyRequest, DISCLAIMER, REFUSALS } from '@/lib/autopilot/guardrails'
import { answerWithLlm, hasLlm } from '@/lib/autopilot/llm.server'
import { potMarket } from '@/lib/autopilot/market.server'
import { getStrategy, listRuns } from '@/lib/autopilot/store.server'
import { fetchPot } from '@/lib/pot-index/client'
import { operatorConnection } from '@/lib/pot-index/operator.server'

/**
 * POST /api/autopilot/copilot { question, potMint, strategyId? }
 * 1. Advice / forecast / yield / trade requests get a fixed refusal (no model call).
 * 2. Facts: pot on-chain + live CoinGecko + the strategy's run log.
 * 3. Template answer from facts; Claude may rephrase it, and the rephrasing must pass checkAnswer
 *    (only numbers from the facts, no advice phrasing), else the template is returned.
 */
export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { question?: string; potMint?: string; strategyId?: string }
    const question = String(b.question ?? '').trim().slice(0, 600)
    if (!question) return NextResponse.json({ error: 'empty' }, { status: 400 })
    const kind = classifyRequest(question)
    if (kind !== 'ok') return NextResponse.json({ answer: REFUSALS[kind], kind, source: 'guardrail', facts: [], disclaimer: DISCLAIMER })

    const connection = operatorConnection()
    const pot = await fetchPot(connection, new PublicKey(b.potMint ?? ''))
    if (!pot) return NextResponse.json({ error: 'pot not found' }, { status: 404 })
    const strategy = b.strategyId ? await getStrategy(b.strategyId).catch(() => null) : null
    const runs = strategy ? await listRuns(strategy.id, 10).catch(() => []) : []
    let legs: CopilotContext['legs'] = []
    try {
      legs = (await potMarket(connection, pot)).legs
    } catch {
      legs = []
    }
    const base = { potName: pot.name, potSymbol: pot.symbol, legs, rule: strategy?.rule ?? null, runs: runs.filter((r) => r.status !== 'pending'), dataAt: new Date().toISOString() }
    const ctx: CopilotContext = { ...base, facts: buildFacts(base) }
    const intent = detectIntent(question)
    const reference = templateAnswer(intent, ctx)
    if (!hasLlm()) return NextResponse.json({ answer: reference, intent, source: 'template', facts: ctx.facts, disclaimer: DISCLAIMER })
    const out = await answerWithLlm(question, ctx.facts, reference, allowedNumbers(ctx.rule)).catch(() => ({ text: reference, source: 'template' as const, problems: ['llm unavailable'] }))
    return NextResponse.json({ answer: out.text, intent, source: out.source, facts: ctx.facts, disclaimer: DISCLAIMER })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}
