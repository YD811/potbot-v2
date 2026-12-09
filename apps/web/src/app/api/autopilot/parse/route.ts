import { NextResponse } from 'next/server'
import { PublicKey } from '@solana/web3.js'
import { hasLlm, parseWithLlm } from '@/lib/autopilot/llm.server'
import { parseStrategy } from '@/lib/autopilot/parse'
import { classifyRequest } from '@/lib/autopilot/guardrails'
import { describeRule } from '@/lib/autopilot/strategy'

/**
 * POST /api/autopilot/parse { text, potMint } → { rule, description, assumptions, errors, parser }
 * Claude parses the person's words into a rule when ANTHROPIC_API_KEY is set; the deterministic
 * parser otherwise (or if the LLM fails). Either way the rule passes validateRule. Nothing is saved.
 */
export const runtime = 'nodejs'

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { text?: string; potMint?: string }
    const text = String(b.text ?? '').trim()
    const potMint = new PublicKey(b.potMint ?? '').toBase58()
    if (!text) return NextResponse.json({ error: 'empty' }, { status: 400 })
    // The advice/forecast gate runs before any model sees the text.
    if (classifyRequest(text) !== 'ok') {
      const r = parseStrategy(text, potMint)
      return NextResponse.json({ ...r, description: null, parser: 'rules' })
    }
    let r = null
    let parser: 'llm' | 'rules' = 'rules'
    if (hasLlm()) {
      try {
        r = await parseWithLlm(text, potMint)
        parser = 'llm'
      } catch {
        r = null
      }
    }
    if (!r) r = parseStrategy(text, potMint)
    return NextResponse.json({ ...r, description: r.rule ? describeRule(r.rule) : null, parser })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}
