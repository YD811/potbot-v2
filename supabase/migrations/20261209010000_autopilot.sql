-- Pot Autopilot (Long Tail hackathon, AI Agents track).
-- A strategy is a person's own DCA rule for one pot. The agent runs it from a per-strategy address
-- that the person approved an SPL allowance to. Server-side only (service role); RLS on, no policies.
create table if not exists public.autopilot_strategies (
  id uuid primary key default gen_random_uuid(),
  owner text not null,
  pot_mint text not null,
  rule jsonb not null,
  rule_hash text not null,
  agent text not null unique,
  source_text text,
  status text not null default 'pending' check (status in ('pending', 'active', 'paused', 'revoked')),
  approve_sig text,
  revoke_sig text,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists autopilot_strategies_owner_idx on public.autopilot_strategies (owner);
create index if not exists autopilot_strategies_status_idx on public.autopilot_strategies (status);

-- One row per scheduled slot. The unique key is the lock: a slot can be attempted once.
create table if not exists public.autopilot_runs (
  id uuid primary key default gen_random_uuid(),
  strategy_id uuid not null references public.autopilot_strategies (id) on delete cascade,
  slot text not null,
  status text not null check (status in ('pending', 'executed', 'skipped', 'failed')),
  amount_usdc numeric not null default 0,
  summary text,
  checks jsonb,
  facts jsonb,
  signature text,
  sweep_signature text,
  error text,
  created_at timestamptz not null default now(),
  unique (strategy_id, slot)
);
create index if not exists autopilot_runs_strategy_idx on public.autopilot_runs (strategy_id, created_at desc);

alter table public.autopilot_strategies enable row level security;
alter table public.autopilot_runs enable row level security;
