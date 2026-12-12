/**
 * Strategy and run storage (Supabase, service role, server only).
 * Table schema: supabase/migrations/20261209010000_autopilot.sql.
 */
import 'server-only'
import crypto from 'node:crypto'
import { createServerSupabase } from '@/lib/supabase'
import type { Check, Fact } from './checks'
import { canonicalJson, type RunRecord, type StrategyRule } from './strategy'

export type StrategyStatus = 'pending' | 'active' | 'paused' | 'revoked'

export interface StrategyRow {
  id: string
  owner: string
  pot_mint: string
  rule: StrategyRule
  rule_hash: string
  agent: string
  source_text: string | null
  status: StrategyStatus
  approve_sig: string | null
  revoke_sig: string | null
  created_at: string
  activated_at: string | null
}

export interface RunRow {
  id: string
  strategy_id: string
  slot: string
  status: 'pending' | 'executed' | 'skipped' | 'failed'
  amount_usdc: number
  summary: string | null
  checks: Check[] | null
  facts: Fact[] | null
  signature: string | null
  sweep_signature: string | null
  error: string | null
  created_at: string
}

export function ruleHash(rule: StrategyRule): string {
  return crypto.createHash('sha256').update(canonicalJson(rule)).digest('hex')
}

const db = () => createServerSupabase()

export async function insertStrategy(s: Omit<StrategyRow, 'created_at' | 'activated_at' | 'approve_sig' | 'revoke_sig' | 'status'>): Promise<void> {
  const { error } = await db().from('autopilot_strategies').insert({ ...s, status: 'pending' })
  if (error) throw new Error(error.message)
}

export async function getStrategy(id: string): Promise<StrategyRow | null> {
  const { data, error } = await db().from('autopilot_strategies').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as StrategyRow) ?? null
}

export async function listStrategies(owner: string): Promise<StrategyRow[]> {
  const { data, error } = await db().from('autopilot_strategies').select('*').eq('owner', owner).neq('status', 'pending').order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as StrategyRow[]) ?? []
}

export async function activeStrategies(): Promise<StrategyRow[]> {
  const { data, error } = await db().from('autopilot_strategies').select('*').eq('status', 'active')
  if (error) throw new Error(error.message)
  return (data as StrategyRow[]) ?? []
}

export async function setStatus(id: string, status: StrategyStatus, extra: Partial<StrategyRow> = {}): Promise<void> {
  const { error } = await db().from('autopilot_strategies').update({ status, ...extra, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function listRuns(strategyId: string, limit = 50): Promise<RunRow[]> {
  const { data, error } = await db().from('autopilot_runs').select('*').eq('strategy_id', strategyId).order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return (data as RunRow[]) ?? []
}

export function toRunRecords(rows: RunRow[]): RunRecord[] {
  return rows
    .filter((r) => r.status !== 'pending')
    .map((r) => ({ slot: r.slot, status: r.status as RunRecord['status'], amountUsdc: Number(r.amount_usdc), at: r.created_at }))
}

/**
 * Claim a slot. Returns the run id, or null if the slot was already claimed (unique key), so two
 * cron invocations can never both run the same slot.
 */
export async function claimSlot(strategyId: string, slot: string): Promise<string | null> {
  const { data, error } = await db().from('autopilot_runs').insert({ strategy_id: strategyId, slot, status: 'pending' }).select('id').single()
  if (error) {
    if (error.code === '23505') return null
    throw new Error(error.message)
  }
  return (data as { id: string }).id
}

export async function finishRun(id: string, r: Partial<RunRow>): Promise<void> {
  const { error } = await db().from('autopilot_runs').update(r).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Latest finished runs across every strategy, newest first: the public agent log on /autopilot. */
export async function listRecentRuns(limit = 12): Promise<Array<RunRow & { pot_mint: string; owner: string }>> {
  const { data, error } = await db()
    .from('autopilot_runs')
    .select('*, autopilot_strategies!inner(pot_mint, owner)')
    .neq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return ((data ?? []) as Array<RunRow & { autopilot_strategies: { pot_mint: string; owner: string } }>).map(({ autopilot_strategies: s, ...r }) => ({ ...r, pot_mint: s.pot_mint, owner: s.owner }))
}
