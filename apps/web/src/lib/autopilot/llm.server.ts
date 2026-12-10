/**
 * LLM calls (Anthropic Messages API over fetch, no SDK). Optional: without ANTHROPIC_API_KEY the
 * Autopilot uses the deterministic parser and the template answers, and nothing else changes.
 *
 * The model never touches keys, transactions or numbers of its own:
 *   - parseWithLlm returns a rule that still goes through validateRule;
 *   - answerWithLlm may only rephrase the facts pack, and its answer goes through checkAnswer.
 */
import 'server-only'
import type { Fact } from './checks'
import { checkAnswer, DISCLAIMER } from './guardrails'
import { validateRule, type StrategyRule } from './strategy'

const API = 'https://api.anthropic.com/v1/messages'
const MODEL = process.env.AUTOPILOT_LLM_MODEL || 'claude-haiku-5-5'

export function hasLlm(): boolean {
  return !!process.env.ANTHROPIC_API_KEY
}

interface ToolUse {
  type: 'tool_use'
  name: string
  input: Record<string, unknown>
}
interface TextBlock {
  type: 'text'
  text: string
}

async function call(body: Record<string, unknown>): Promise<Array<ToolUse | TextBlock>> {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY ?? '', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 700, temperature: 0, ...body }),
    signal: AbortSignal.timeout(25_000),
  })
  if (!r.ok) throw new Error(`LLM ${r.status}`)
  const j = (await r.json()) as { content: Array<ToolUse | TextBlock> }
  return j.content
}

// ------------------------------------------------------------------------------------------------
// Strategy parsing
// ------------------------------------------------------------------------------------------------

const PARSE_SYSTEM = `You turn a person's own DCA instruction into a strict rule for PotBot Autopilot.
Rules:
- Only encode what the person said. Never choose an asset, an amount, a schedule or a condition for them.
- If the text asks you to choose for them, asks for advice or a prediction, or lacks an amount or a frequency, call set_rule with refusal set and explain in one sentence what is missing.
- The pot is chosen in the UI; do not set it.
- Defaults you may apply, and must list in assumptions: hourUtc 14; weekly without a day = Monday (1); monthly without a day = 1; no total cap = amount x 12 (weekly), x 30 (daily), x 6 (monthly), max 5000.
- Conditions only make the agent skip a run: skip_if_pot_up (pct > 0) or skip_if_pot_down (pct < 0), window 7 or 30 days.
- The text may be in any language.`

const RULE_TOOL = {
  name: 'set_rule',
  description: 'Return the parsed rule, or a refusal.',
  input_schema: {
    type: 'object',
    properties: {
      refusal: { type: 'string', description: 'Set only if the rule cannot be built from what the person said.' },
      amountUsdc: { type: 'number' },
      cadence: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
      weekday: { type: 'integer', minimum: 0, maximum: 6, description: '0 = Sunday' },
      monthDay: { type: 'integer', minimum: 1, maximum: 28 },
      hourUtc: { type: 'integer', minimum: 0, maximum: 23 },
      maxPerMonthUsdc: { type: 'number' },
      totalCapUsdc: { type: 'number' },
      endsAt: { type: 'string', description: 'ISO date' },
      conditions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { kind: { type: 'string', enum: ['skip_if_pot_up', 'skip_if_pot_down'] }, windowDays: { type: 'integer', enum: [7, 30] }, pct: { type: 'number' } },
          required: ['kind', 'windowDays', 'pct'],
        },
      },
      assumptions: { type: 'array', items: { type: 'string' } },
    },
  },
}

export async function parseWithLlm(text: string, potMint: string): Promise<{ rule: StrategyRule | null; errors: string[]; assumptions: string[] }> {
  const content = await call({ system: PARSE_SYSTEM, tools: [RULE_TOOL], tool_choice: { type: 'tool', name: 'set_rule' }, messages: [{ role: 'user', content: text.slice(0, 1000) }] })
  const use = content.find((c): c is ToolUse => c.type === 'tool_use')
  if (!use) throw new Error('no tool call')
  const x = use.input
  if (typeof x.refusal === 'string' && x.refusal) return { rule: null, errors: [x.refusal], assumptions: [] }
  const rule: StrategyRule = {
    version: 1,
    potMint,
    amountUsdc: Number(x.amountUsdc),
    cadence: x.cadence as StrategyRule['cadence'],
    ...(x.cadence === 'weekly' ? { weekday: Number(x.weekday ?? 1) } : {}),
    ...(x.cadence === 'monthly' ? { monthDay: Number(x.monthDay ?? 1) } : {}),
    hourUtc: Number(x.hourUtc ?? 14),
    ...(x.maxPerMonthUsdc !== undefined ? { maxPerMonthUsdc: Number(x.maxPerMonthUsdc) } : {}),
    totalCapUsdc: Number(x.totalCapUsdc),
    ...(typeof x.endsAt === 'string' ? { endsAt: x.endsAt } : {}),
    conditions: Array.isArray(x.conditions) ? (x.conditions as StrategyRule['conditions']) : [],
  }
  const v = validateRule(rule)
  const assumptions = Array.isArray(x.assumptions) ? (x.assumptions as string[]).map(String).slice(0, 6) : []
  return v.ok ? { rule, errors: [], assumptions } : { rule: null, errors: v.errors, assumptions }
}

// ------------------------------------------------------------------------------------------------
// Copilot answers
// ------------------------------------------------------------------------------------------------

const ANSWER_SYSTEM = `You are PotBot Copilot. You explain a PotBot pot (an on-chain basket of tokenized assets on Solana) and what the person's Autopilot rule did.
Hard rules:
- Use ONLY numbers that appear in FACTS or in the reference answer. Never compute new numbers, never estimate, never round differently than shown.
- Never tell the person what to buy, sell or hold, how much, or when. Never predict prices. Never mention yield, APY or returns; PotBot does not offer them.
- Never name other protocols except "Kamino, Jupiter and similar platforms" when relevant.
- If FACTS do not answer the question, say what you can show instead.
- At most 110 words, plain English, no headings. End with "Data by CoinGecko." when you used market data.`

export async function answerWithLlm(question: string, facts: Fact[], reference: string, allowed: number[]): Promise<{ text: string; source: 'llm' | 'template'; problems: string[] }> {
  const factsBlock = facts.map((f) => `${f.label}: ${f.value}${f.unit === 'pct' ? '%' : f.unit === 'usd' ? ' USD' : f.unit === 'usdc' ? ' USDC' : ''} [${f.source}, ${f.at}]`).join('\n')
  const user = `FACTS:\n${factsBlock}\n\nREFERENCE ANSWER (correct, may be rephrased):\n${reference}\n\nQUESTION:\n${question.slice(0, 600)}`
  let problems: string[] = []
  for (let attempt = 0; attempt < 2; attempt++) {
    const extra = attempt ? `\n\nYour previous answer was rejected: ${problems.join('; ')}. Use only FACTS numbers.` : ''
    const content = await call({ system: ANSWER_SYSTEM, messages: [{ role: 'user', content: user + extra }] })
    const text = content
      .filter((c): c is TextBlock => c.type === 'text')
      .map((c) => c.text)
      .join('')
      .trim()
    const check = checkAnswer(text, facts, allowed)
    if (check.ok && text) return { text, source: 'llm', problems: [] }
    problems = check.problems
  }
  return { text: reference, source: 'template', problems }
}

export { DISCLAIMER }
