'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ConnectButton } from '@/components/ConnectButton'
import { DevnetFaucet } from '@/components/pot-index/DevnetFaucet'
import {
  useMyIndexBalance,
  usePotIndexActions,
  usePotIndexProgram,
  usePotStats,
  usePots,
  useMyUsdcBalance,
} from '@/hooks/usePotIndex'
import { assetByMint, explorerTx } from '@/lib/pot-index/registry'
import { ENTRY_FEE_BPS, EXIT_FEE_BPS, type PotView } from '@/lib/pot-index/client'
import { fetchPlantHistory, type PlantHistory } from '@/lib/pocket-garden/chain'
import { potMove, type MarketPayload, type PotMove, type LegWeight } from '@/lib/pocket-garden/market'
import {
  CONDITION_COPY,
  DAY_S,
  DEFAULT_CARE,
  LIMITS,
  STAGES,
  canWater,
  plantState,
  sanitizeCare,
  wateringCalendar,
  type CareSettings,
  type PlantState,
  type Watering,
} from '@/lib/pocket-garden/model'
import { DEMO_SEEDS, type Seed } from '@/lib/pocket-garden/seeds'
import { RARITY_NAME, SPECIES_NAME, drawSeed, seedInput, themeOf, type SeedTraits } from '@/lib/pocket-garden/seed'
import { useGardenPrefs, type GardenPrefs, type PlantPrefs } from '@/lib/pocket-garden/store'
import { CoinGeckoCredit, PocketPlant, Sparkline } from './PocketPlant'

const nowS = () => Math.floor(Date.now() / 1000)
const usd = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const pct = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`)

function useMarkets() {
  return useQuery<MarketPayload>({
    queryKey: ['pocket-garden', 'markets'],
    queryFn: async () => {
      const r = await fetch('/api/grow/market')
      if (!r.ok) throw new Error('market data unavailable')
      return r.json()
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}

/** What every plant card and panel needs, whether the plant is live on-chain or a demo. */
interface PlantVM {
  key: string
  prefs: PlantPrefs
  seedName: string
  legs: LegWeight[]
  state: PlantState
  waterings: Watering[]
  move: PotMove
  shares: number
  now: number
  demo: boolean
  seed: SeedTraits
  /** inputs of the seed hash, shown so anyone can verify it */
  owner: string
  potKey: string
  usdcBalance?: number
  water: (amountUsdc: number) => Promise<string | null>
  harvest: (fraction: number) => Promise<string | null>
}

// ───────────────────────────── page ─────────────────────────────

export function PocketGardenApp() {
  const { pubkey } = usePotIndexProgram()
  const pots = usePots()
  const markets = useMarkets()
  const livePots = useMemo(() => (pots.data ?? []).filter((p) => p.finalized && !p.paused), [pots.data])
  const canGoLive = !!pubkey && livePots.length > 0
  const [forceDemo, setForceDemo] = useState(false)
  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1') setForceDemo(true)
  }, [])
  const demo = forceDemo || !canGoLive

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-10 sm:px-6 sm:pt-14">
      <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-accent">Pocket Garden · on Solana</p>
          <h1 className="mt-3 font-display text-[40px] font-semibold leading-[1.02] tracking-[-0.03em] text-white sm:text-6xl">
            Grow a basket, <span className="italic text-pot-accent">one watering at a time.</span>
          </h1>
          <p className="mt-5 max-w-[38em] text-lg text-pot-muted">
            Pick a seed (a basket of assets), plant it, and water it when you like: each watering buys a little more of the basket. The plant grows with the days you show up, not with how much you put in. Harvest any time.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          <ConnectButton />
          {canGoLive ? (
            <button onClick={() => setForceDemo((v) => !v)} className="text-sm text-pot-muted underline hover:text-white">
              {forceDemo ? 'Back to my real garden' : 'Show the demo garden'}
            </button>
          ) : null}
        </div>
      </header>

      <HowItWorks />

      {demo ? (
        <DemoGarden markets={markets.data} reason={forceDemo ? 'chosen' : pubkey ? 'no-pots' : 'no-wallet'} />
      ) : (
        <LiveGarden owner={pubkey!.toBase58()} pots={livePots} markets={markets.data} />
      )}

      <div className="mt-10 border-t border-pot-border pt-6">
        <CoinGeckoCredit mode={markets.data?.mode} capturedAt={markets.data?.capturedAt} />
        <RiskNote />
      </div>
    </div>
  )
}

function HowItWorks() {
  const rows = [
    { t: 'Seed', b: 'A basket of tokenized assets on Solana (a POTfolio pot). Your plant is your own position in it.' },
    { t: 'Water', b: 'Buys more of the basket with USDC. One watering a day counts. You set the can size and a weekly limit.' },
    { t: 'Grow', b: `${STAGES.map((s) => `${s.name} ${s.days}d`).join(' · ')}. Days watered, not dollars.` },
    { t: 'Harvest', b: 'An ordinary exit from the pot, 25%, 50% or all, whenever you want. The plant stays in your garden.' },
  ]
  return (
    <section className="mt-10 grid gap-3 sm:grid-cols-4">
      {rows.map((r) => (
        <div key={r.t} className="rounded-2xl border border-pot-border bg-pot-card p-4">
          <p className="font-display text-lg font-semibold text-white">{r.t}</p>
          <p className="mt-1 text-sm text-pot-muted">{r.b}</p>
        </div>
      ))}
    </section>
  )
}

function RiskNote() {
  return (
    <p className="mt-3 max-w-[60em] text-xs leading-relaxed text-pot-muted">
      Watering buys real assets whose prices go down as well as up. The plant shows what the market did to your basket; it is not advice and promises no return. Missing a day costs nothing: plants never die and never shrink. Fees come from the POTfolio program: {ENTRY_FEE_BPS / 100}% on each watering, {EXIT_FEE_BPS / 100}% on a harvest. Devnet: test tokens only.
    </p>
  )
}

// ───────────────────────────── garden grid ─────────────────────────────

function GardenGrid({
  plants,
  seeds,
  onPlant,
  selected,
  setSelected,
  onUpdate,
  onRemove,
  headline,
  extra,
  allowOwn = false,
}: {
  plants: PlantVM[]
  seeds: Seed[]
  onPlant: (seed: Seed, nickname: string, own: boolean) => void | Promise<void>
  /** live garden: offer "my own pot" (a personal copy of the basket) */
  allowOwn?: boolean
  selected: string | null
  setSelected: (k: string | null) => void
  onUpdate: (key: string, fn: (p: PlantPrefs) => PlantPrefs) => void
  onRemove: (key: string) => void
  headline: React.ReactNode
  extra?: React.ReactNode
}) {
  const sel = plants.find((p) => p.key === selected) ?? null
  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>{headline}</div>
        {extra}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {plants.map((p) => (
          <button
            key={p.key}
            onClick={() => setSelected(p.key)}
            className={`group flex flex-col items-center rounded-3xl border bg-gradient-to-b from-pot-card to-pot-dark p-4 text-left transition hover:border-pot-muted/60 ${selected === p.key ? 'border-pot-accent' : 'border-pot-border'}`}
          >
            <PocketPlant stage={p.state.stage} condition={p.state.harvested ? 'healthy' : p.state.condition} name={p.prefs.nickname} seed={p.seed} />
            <p className="mt-2 font-display text-lg font-semibold text-white">{p.prefs.nickname}</p>
            <p className="text-xs text-pot-muted">
              {p.seedName} · {p.state.stageName}
            </p>
            <RarityTag seed={p.seed} />
            <CardStatus vm={p} />
          </button>
        ))}
        <SeedPicker seeds={seeds} planted={allowOwn ? [] : plants.map((p) => p.prefs.seedId)} onPlant={onPlant} allowOwn={allowOwn} />
      </div>
      {sel ? <PlantPanel vm={sel} onClose={() => setSelected(null)} onUpdate={(fn) => onUpdate(sel.key, fn)} onRemove={() => { onRemove(sel.key); setSelected(null) }} /> : null}
    </section>
  )
}

const RARITY_TONE: Record<SeedTraits['rarity'], string> = {
  common: 'border-pot-border text-pot-muted',
  uncommon: 'border-pot-green/60 text-pot-green',
  rare: 'border-[#9B7BC4]/70 text-[#9B7BC4]',
  legendary: 'border-pot-amber/80 text-pot-amber',
}

function RarityTag({ seed }: { seed: SeedTraits }) {
  return <span className={`mt-1 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${RARITY_TONE[seed.rarity]}`}>{RARITY_NAME[seed.rarity]}</span>
}

function SeedCard({ seed, fresh, owner, potKey }: { seed: SeedTraits; fresh: boolean; owner: string; potKey: string }) {
  const [open, setOpen] = useState(false)
  const pattern = seed.pattern !== 'plain' ? ` with ${seed.pattern}` : ''
  const rim = seed.rim ? (seed.rarity === 'legendary' ? ' and a gold rim' : ' and a cream rim') : ''
  return (
    <div className={`rounded-2xl border bg-pot-card p-4 ${fresh ? 'border-pot-amber/70' : 'border-pot-border'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-white">{fresh ? 'Your seed packet opened' : 'Your seed'}</p>
        <RarityTag seed={seed} />
      </div>
      <p className="mt-1 text-sm text-pot-muted">
        {SPECIES_NAME[seed.species]}{seed.native ? '' : ' (a rare cross from another garden)'} in a {seed.glaze.name.toLowerCase()} pot{pattern}{rim}. {seed.species !== 'violet' ? ` The ${SPECIES_NAME[seed.species].toLowerCase()} art is still growing, so it shows as a violet for now.` : ''} Looks only: it never changes with how much you put in.
      </p>
      <button onClick={() => setOpen((v) => !v)} className="mt-2 text-xs text-pot-muted underline hover:text-white">{open ? 'Hide' : 'Verify this seed'}</button>
      {open ? (
        <p className="mt-2 break-all font-mono text-[11px] text-pot-muted">
          sha256(&quot;{seedInput(owner, potKey, seed.edition)}&quot;) = {seed.hash}. Rarity: first 4 bytes mod 100 (Common under 60, Uncommon under 85, Rare under 97, else Legendary). Same wallet and pot, same seed: nothing to re-roll.
        </p>
      ) : null}
    </div>
  )
}

function CardStatus({ vm }: { vm: PlantVM }) {
  const chk = canWater(vm.waterings, vm.prefs.care, vm.now)
  const cond = vm.state.stage === 0 ? 'Planted' : CONDITION_COPY[vm.state.condition].label
  const [text, tone] = vm.state.harvested
    ? ['Harvested', 'text-pot-amber']
    : vm.state.due && chk.ok
      ? [`${cond} · ready for water`, 'text-pot-green']
      : [cond, 'text-pot-muted']
  return <p className={`mt-1 text-xs ${tone}`}>{text}</p>
}

function SeedPicker({ seeds, planted, onPlant, allowOwn }: { seeds: Seed[]; planted: string[]; onPlant: (s: Seed, nickname: string, own: boolean) => void | Promise<void>; allowOwn: boolean }) {
  const [open, setOpen] = useState(false)
  const [own, setOwn] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pick, setPick] = useState<Seed | null>(null)
  const [nick, setNick] = useState('')
  const free = seeds.filter((s) => !planted.includes(s.id))
  if (free.length === 0) return null
  if (!open)
    return (
      <button
        onClick={() => setOpen(true)}
        disabled={free.length === 0}
        className="flex aspect-[3/4] flex-col items-center justify-center rounded-3xl border border-dashed border-pot-border p-4 text-pot-muted transition hover:border-pot-accent hover:text-white disabled:opacity-40"
      >
        <span className="text-4xl">+</span>
        <span className="mt-2 font-display text-lg">Plant a seed</span>
        <span className="text-xs">{free.length ? `${free.length} seed packets` : 'All seeds planted'}</span>
      </button>
    )
  return (
    <div className="col-span-2 rounded-3xl border border-pot-accent/60 bg-pot-card p-4 sm:col-span-3 lg:col-span-4">
      <div className="flex items-center justify-between">
        <p className="font-display text-xl font-semibold text-white">Choose a seed packet</p>
        <button onClick={() => { setOpen(false); setPick(null) }} className="text-sm text-pot-muted hover:text-white">Close</button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {free.map((s) => (
          <button
            key={s.id}
            onClick={() => { setPick(s); setNick(s.name.split(' ')[0]) }}
            className={`rounded-2xl border p-4 text-left transition ${pick?.id === s.id ? 'border-pot-accent bg-pot-dark' : 'border-pot-border hover:border-pot-muted/60'}`}
          >
            <p className="font-semibold text-white">{s.name}</p>
            <p className="mt-1 text-xs text-pot-muted">{s.blurb}</p>
            <p className="mt-2 font-mono text-[11px] text-pot-muted">{s.legs.map((l) => `${l.symbol} ${l.weightBps / 100}%`).join(' · ')}</p>
          </button>
        ))}
      </div>
      {pick ? (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm text-pot-muted">
            Name your plant
            <input value={nick} maxLength={14} onChange={(e) => setNick(e.target.value)} className="mt-1 block w-48 rounded-xl border border-pot-border bg-pot-dark px-3 py-2 text-white" />
          </label>
          {allowOwn ? (
            <div className="flex flex-col gap-1 text-sm">
              <label className="flex items-center gap-2 text-white"><input type="radio" checked={own} onChange={() => setOwn(true)} /> My own pot: a personal copy of this basket, only my money in it</label>
              <label className="flex items-center gap-2 text-pot-muted"><input type="radio" checked={!own} onChange={() => setOwn(false)} /> Join the public pot</label>
            </div>
          ) : null}
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                await onPlant(pick, nick.trim() || pick.name, allowOwn && own)
                setOpen(false)
                setPick(null)
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e))
              } finally {
                setBusy(false)
              }
            }}
            className="rounded-full bg-pot-accent px-5 py-2.5 font-semibold text-[#1A120C] disabled:opacity-50"
          >
            {busy ? 'Planting…' : `Plant ${pick.name}`}
          </button>
          <p className="text-xs text-pot-muted">
            {allowOwn && own
              ? 'Creates your own POTfolio pot with the same assets and weights (two wallet signatures, about 0.02 devnet SOL of account rent). Nothing is bought until you water.'
              : 'Planting is free. Nothing is bought until you water.'}
          </p>
          {err ? <p className="w-full text-xs text-pot-accent">{err}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

// ───────────────────────────── plant panel ─────────────────────────────

function PlantPanel({ vm, onClose, onUpdate, onRemove }: { vm: PlantVM; onClose: () => void; onUpdate: (fn: (p: PlantPrefs) => PlantPrefs) => void; onRemove: () => void }) {
  const { state, prefs } = vm
  const care = prefs.care
  const [amount, setAmount] = useState(care.canUsdc)
  useEffect(() => setAmount(care.canUsdc), [care.canUsdc])
  const check = canWater(vm.waterings, care, vm.now, amount)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null)
  const [confirmHarvest, setConfirmHarvest] = useState<number | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const lowBalance = vm.usdcBalance != null && vm.usdcBalance < amount

  const run = async (label: string, fn: () => Promise<string | null>, ok: string) => {
    setBusy(label)
    setMsg(null)
    try {
      const sig = await fn()
      setMsg({ ok: true, text: ok, sig: sig ?? undefined })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
      setConfirmHarvest(null)
    }
  }

  const cal = wateringCalendar(vm.waterings, vm.now, 28)
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-3xl border border-pot-border bg-pot-dark p-5 sm:rounded-3xl sm:p-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-accent">{vm.demo ? 'Demo plant' : 'Your plant · devnet'}</p>
            <h2 className="mt-1 font-display text-3xl font-semibold text-white">{prefs.nickname}</h2>
            <p className="text-sm text-pot-muted">{vm.seedName} · {vm.legs.map((l) => `${l.symbol} ${l.weightBps / 100}%`).join(' · ')}</p>
          </div>
          <button onClick={onClose} className="rounded-full border border-pot-border px-3 py-1 text-sm text-pot-muted hover:text-white">Close</button>
        </div>

        <div className="mt-6 grid gap-8 md:grid-cols-[auto,1fr]">
          <div className="flex flex-col items-center">
            <PocketPlant stage={state.stage} condition={state.harvested ? 'healthy' : state.condition} name={prefs.nickname} size="lg" pulse={busy === 'water'} seed={vm.seed} />
            <p className="mt-2 font-display text-xl text-white">{state.stageName}</p>
            {state.next ? (
              <div className="mt-2 w-56">
                <div className="h-2 rounded-full bg-pot-border">
                  <div className="h-2 rounded-full bg-pot-green" style={{ width: `${Math.round(state.next.progress * 100)}%` }} />
                </div>
                <p className="mt-1 text-center text-xs text-pot-muted">{state.next.daysLeft} more watering day{state.next.daysLeft === 1 ? '' : 's'} to {state.next.name}</p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-pot-muted">Fully grown.</p>
            )}
          </div>

          <div className="space-y-5">
            <SeedCard seed={vm.seed} fresh={state.stage === 0} owner={vm.owner} potKey={vm.potKey} />
            <div className="rounded-2xl border border-pot-border bg-pot-card p-4">
              <p className="font-semibold text-white">{state.harvested ? 'Harvested' : CONDITION_COPY[state.condition].label}</p>
              <p className="mt-1 text-sm text-pot-muted">{state.harvested ? 'You took everything out. The plant stays in your garden as a trophy. Water it to grow it again.' : CONDITION_COPY[state.condition].line}</p>
              <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
                <Stat k="You put in" v={usd(state.costUsd)} />
                <Stat k="Worth now" v={usd(state.valueUsd)} />
                <Stat k="Change" v={pct(state.changePct)} tone={state.changePct == null ? undefined : state.changePct >= 0 ? 'up' : 'down'} />
              </div>
            </div>

            <div className="rounded-2xl border border-pot-border bg-pot-card p-4">
              <p className="text-sm text-white">{vm.move.line}</p>
              <Sparkline points={vm.move.sparkline} className="mt-2" />
              <div className="mt-1 flex justify-between text-[11px] text-pot-muted">
                <span>7 days ago</span>
                <span>24h {pct(vm.move.change24h)} · 7d {pct(vm.move.change7d)}</span>
                <span>now</span>
              </div>
            </div>

            <div className="rounded-2xl border border-pot-border bg-pot-card p-4">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-white">Water</p>
                <p className="text-xs text-pot-muted">{check.leftThisWeek} of your {care.weeklyCapUsdc} USDC weekly limit left</p>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {[1, 5, 10, 25].filter((v) => v <= LIMITS.maxCanUsdc).map((v) => (
                  <button key={v} onClick={() => setAmount(v)} className={`rounded-full border px-3 py-1.5 text-sm ${amount === v ? 'border-pot-accent text-white' : 'border-pot-border text-pot-muted hover:text-white'}`}>{v} USDC</button>
                ))}
                <button
                  disabled={!check.ok || !!busy || lowBalance}
                  onClick={() => run('water', () => vm.water(amount), vm.demo ? `Watered with ${amount} USDC (demo: nothing is bought).` : `Watered with ${amount} USDC. The basket was bought on-chain.`)}
                  className="ml-auto rounded-full bg-pot-green px-5 py-2 font-semibold text-[#14120F] disabled:opacity-40"
                >
                  {busy === 'water' ? 'Watering…' : `Water ${amount} USDC`}
                </button>
              </div>
              {!check.ok ? <p className="mt-2 text-xs text-pot-amber">{check.reason}{check.nextAt ? ` Opens ${new Date(check.nextAt * 1000).toLocaleString()}.` : ''}</p> : null}
              {lowBalance ? <p className="mt-2 text-xs text-pot-amber">Not enough test USDC in this wallet. Use the faucet below.</p> : null}
              <div className="mt-4">
                <p className="text-xs text-pot-muted">Last 28 days</p>
                <div className="mt-1 grid grid-cols-[repeat(28,minmax(0,1fr))] gap-1">
                  {cal.map((c) => (
                    <span key={c.day} title={new Date(c.day * DAY_S * 1000).toDateString()} className={`h-3 rounded-sm ${c.watered ? 'bg-pot-green' : 'bg-pot-border'}`} />
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-pot-muted">{state.daysWatered} day{state.daysWatered === 1 ? '' : 's'} watered in total. Gaps are fine.</p>
              </div>
            </div>

            <div className="rounded-2xl border border-pot-border bg-pot-card p-4">
              <p className="font-semibold text-white">Harvest</p>
              <p className="mt-1 text-xs text-pot-muted">An ordinary exit from the pot to USDC, at today&apos;s prices, minus the {EXIT_FEE_BPS / 100}% exit fee. Your plant keeps its size.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {[0.25, 0.5, 1].map((f) => (
                  <button
                    key={f}
                    disabled={!(vm.shares > 0) || !!busy}
                    onClick={() => setConfirmHarvest(f)}
                    className={`rounded-full border px-4 py-1.5 text-sm disabled:opacity-40 ${confirmHarvest === f ? 'border-pot-amber text-white' : 'border-pot-border text-pot-muted hover:text-white'}`}
                  >
                    {f === 1 ? 'Everything' : `${f * 100}%`}
                  </button>
                ))}
              </div>
              {confirmHarvest ? (
                <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-pot-amber/50 p-3 text-sm">
                  <span className="text-white">Take out about {usd(state.valueUsd * confirmHarvest * (1 - EXIT_FEE_BPS / 10_000))}?</span>
                  <button onClick={() => run('harvest', () => vm.harvest(confirmHarvest), vm.demo ? 'Harvested (demo: no USDC moves).' : 'Harvested. USDC is back in your wallet.')} className="rounded-full bg-pot-amber px-4 py-1.5 font-semibold text-[#14120F]">
                    {busy === 'harvest' ? 'Harvesting…' : 'Yes, harvest'}
                  </button>
                  <button onClick={() => setConfirmHarvest(null)} className="text-pot-muted hover:text-white">Cancel</button>
                </div>
              ) : null}
            </div>

            {msg ? (
              <p className={`text-sm ${msg.ok ? 'text-pot-green' : 'text-pot-accent'}`}>
                {msg.text}{' '}
                {msg.sig ? <a href={explorerTx(msg.sig)} target="_blank" rel="noopener noreferrer" className="underline">View on Explorer</a> : null}
              </p>
            ) : null}

            <div>
              <button onClick={() => setShowSettings((v) => !v)} className="text-sm text-pot-muted underline hover:text-white">{showSettings ? 'Hide care settings' : 'Care settings and limits'}</button>
              {showSettings ? <CareEditor prefs={prefs} onSave={(nickname, c) => onUpdate((p) => ({ ...p, nickname, care: c }))} onRemove={onRemove} canRemove={!(vm.shares > 0)} /> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Stat({ k, v, tone }: { k: string; v: string; tone?: 'up' | 'down' }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-pot-muted">{k}</p>
      <p className={`font-mono text-base ${tone === 'up' ? 'text-pot-green' : tone === 'down' ? 'text-pot-accent' : 'text-white'}`}>{v}</p>
    </div>
  )
}

function CareEditor({ prefs, onSave, onRemove, canRemove }: { prefs: PlantPrefs; onSave: (nickname: string, c: CareSettings) => void; onRemove: () => void; canRemove: boolean }) {
  const [nick, setNick] = useState(prefs.nickname)
  const [can, setCan] = useState(prefs.care.canUsdc)
  const [cap, setCap] = useState(prefs.care.weeklyCapUsdc)
  const [schedule, setSchedule] = useState(prefs.care.schedule)
  return (
    <div className="mt-3 grid gap-3 rounded-2xl border border-pot-border p-4 text-sm sm:grid-cols-2">
      <label className="text-pot-muted">Name<input value={nick} maxLength={14} onChange={(e) => setNick(e.target.value)} className="mt-1 block w-full rounded-xl border border-pot-border bg-pot-dark px-3 py-2 text-white" /></label>
      <label className="text-pot-muted">Rhythm
        <select value={schedule} onChange={(e) => setSchedule(e.target.value as CareSettings['schedule'])} className="mt-1 block w-full rounded-xl border border-pot-border bg-pot-dark px-3 py-2 text-white">
          <option value="daily">Daily (rests after 2 days without water)</option>
          <option value="weekly">Weekly (rests after 2 weeks without water)</option>
        </select>
      </label>
      <label className="text-pot-muted">Default can (USDC, {LIMITS.minCanUsdc}–{LIMITS.maxCanUsdc})<input type="number" min={LIMITS.minCanUsdc} max={LIMITS.maxCanUsdc} value={can} onChange={(e) => setCan(Number(e.target.value))} className="mt-1 block w-full rounded-xl border border-pot-border bg-pot-dark px-3 py-2 text-white" /></label>
      <label className="text-pot-muted">My weekly limit (USDC, up to {LIMITS.maxWeeklyCapUsdc})<input type="number" min={1} max={LIMITS.maxWeeklyCapUsdc} value={cap} onChange={(e) => setCap(Number(e.target.value))} className="mt-1 block w-full rounded-xl border border-pot-border bg-pot-dark px-3 py-2 text-white" /></label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button onClick={() => onSave(nick.trim() || prefs.nickname, sanitizeCare({ canUsdc: can, weeklyCapUsdc: cap, schedule }))} className="rounded-full bg-pot-accent px-4 py-1.5 font-semibold text-[#1A120C]">Save</button>
        {canRemove ? <button onClick={onRemove} className="text-pot-muted hover:text-white">Remove from garden</button> : <span className="text-xs text-pot-muted">Harvest everything before removing.</span>}
      </div>
    </div>
  )
}

// ───────────────────────────── demo garden ─────────────────────────────

const DEMO_OWNER = 'demo'

function weekMove(legs: LegWeight[], m: MarketPayload | undefined): PotMove {
  return potMove(legs, m?.bySymbol ?? {})
}

/** A starter demo garden: synthetic waterings, real CoinGecko moves. Clearly labelled, no funds move. */
function starterDemo(now: number): GardenPrefs {
  const day = (d: number) => now - d * DAY_S
  const hist = (days: number[], can: number) => days.map((d) => ({ t: day(d) - 3600, usdc: can }))
  const mk = (seed: Seed, nickname: string, days: number[], can: number): PlantPrefs => {
    const waterings = hist(days, can)
    const cost = waterings.reduce((s, w) => s + w.usdc, 0)
    return { seedId: seed.id, potMint: null, nickname, plantedAt: day(Math.max(...days) + 1), care: { ...DEFAULT_CARE, canUsdc: can, weeklyCapUsdc: can * 8 }, demo: { costUsd: cost, waterings, harvests: [], shares: cost } }
  }
  const [blue, sol, stocks] = DEMO_SEEDS
  return {
    demoOffsetDays: 0,
    plants: {
      [blue.id]: mk(blue, 'Bluebell', [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 15, 16, 17, 19], 5),
      [stocks.id]: mk(stocks, 'Stocky', [5, 6, 7, 9, 10, 11, 12, 14], 10),
      [sol.id]: mk(sol, 'Sunny', [1, 2], 5),
    },
  }
}

/** The demo garden has no wallet: it draws seeds for a fixed demo id, so every visitor sees the
 *  same showcase (one seed of each rarity) and can verify it the same way as a real one. */
const DEMO_WALLET = 'demo-g3'
function useDemoWallet(): string {
  return DEMO_WALLET
}

function DemoGarden({ markets, reason }: { markets: MarketPayload | undefined; reason: 'chosen' | 'no-pots' | 'no-wallet' }) {
  const { prefs, update } = useGardenPrefs(DEMO_OWNER)
  const [selected, setSelected] = useState<string | null>(null)
  const [, tick] = useState(0)
  useEffect(() => {
    if (Object.keys(prefs.plants).length === 0 && typeof window !== 'undefined' && !window.localStorage.getItem('pocket-garden:v1:demo')) update(() => starterDemo(nowS()))
  }, [prefs.plants, update])
  const demoWallet = useDemoWallet()
  const offset = prefs.demoOffsetDays ?? 0
  const now = nowS() + offset * DAY_S

  const plants: PlantVM[] = Object.entries(prefs.plants).map(([key, p]) => {
    const seed = DEMO_SEEDS.find((s) => s.id === p.seedId) ?? DEMO_SEEDS[0]
    const d = p.demo ?? { costUsd: 0, waterings: [], harvests: [], shares: 0 }
    const move = weekMove(seed.legs, markets)
    const valueUsd = d.costUsd * (1 + (move.change7d ?? 0) / 100)
    const state = plantState({ waterings: d.waterings, harvests: d.harvests, costUsd: d.costUsd, valueUsd, shares: d.shares, schedule: p.care.schedule, now })
    const setDemo = (fn: (x: typeof d) => typeof d) => update((g) => ({ ...g, plants: { ...g.plants, [key]: { ...g.plants[key], demo: fn(g.plants[key].demo ?? d) } } }))
    return {
      key,
      prefs: p,
      seedName: seed.name,
      legs: seed.legs,
      state,
      waterings: d.waterings,
      move,
      shares: d.shares,
      now,
      demo: true,
      seed: drawSeed(demoWallet, seed.id, seed.theme),
      owner: demoWallet,
      potKey: seed.id,
      water: async (amount) => {
        const chk = canWater(d.waterings, p.care, now, amount)
        if (!chk.ok) throw new Error(chk.reason)
        setDemo((x) => ({ ...x, costUsd: x.costUsd + amount, shares: x.shares + amount, waterings: [...x.waterings, { t: now, usdc: amount }] }))
        return null
      },
      harvest: async (f) => {
        setDemo((x) => ({ ...x, harvests: [...x.harvests, { t: now, shares: x.shares * f, usdc: valueUsd * f }], shares: f >= 1 ? 0 : x.shares * (1 - f), costUsd: f >= 1 ? 0 : x.costUsd * (1 - f) }))
        return null
      },
    }
  })

  const why = reason === 'no-wallet' ? 'Connect a devnet wallet to grow a real one.' : reason === 'no-pots' ? 'No live POTfolio pots on devnet right now, so this is the demo garden.' : ''
  return (
    <GardenGrid
      plants={plants}
      seeds={DEMO_SEEDS}
      selected={selected}
      setSelected={setSelected}
      onPlant={(seed, nickname) => { update((g) => ({ ...g, plants: { ...g.plants, [seed.id]: { seedId: seed.id, potMint: null, nickname, plantedAt: now, care: DEFAULT_CARE, demo: { costUsd: 0, waterings: [], harvests: [], shares: 0 } } } })); setSelected(seed.id) }}
      onUpdate={(key, fn) => update((g) => ({ ...g, plants: { ...g.plants, [key]: fn(g.plants[key]) } }))}
      onRemove={(key) => update((g) => { const { [key]: _, ...rest } = g.plants; return { ...g, plants: rest } })}
      headline={
        <>
          <h2 className="font-display text-3xl font-semibold text-white">Demo garden</h2>
          <p className="mt-1 max-w-[42em] text-sm text-pot-muted">
            Simulated waterings, no funds move. Plant values use this week&apos;s real basket move from CoinGecko. {why}
          </p>
        </>
      }
      extra={
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-pot-muted">Demo clock: {offset ? `+${offset} day${offset === 1 ? '' : 's'}` : 'today'}</span>
          <button onClick={() => { update((g) => ({ ...g, demoOffsetDays: (g.demoOffsetDays ?? 0) + 1 })); tick((n) => n + 1) }} className="rounded-full border border-pot-border px-3 py-1 text-pot-muted hover:text-white">Next day</button>
          <button onClick={() => update(() => starterDemo(nowS()))} className="rounded-full border border-pot-border px-3 py-1 text-pot-muted hover:text-white">Reset demo</button>
        </div>
      }
    />
  )
}

// ───────────────────────────── live garden ─────────────────────────────

/** Personal pots made by Pocket Garden carry this name prefix; they stay out of the seed list. */
export const PERSONAL_PREFIX = 'Garden · '
const isPersonal = (p: PotView) => p.name.startsWith(PERSONAL_PREFIX)

function personalSymbol(nickname: string): string {
  return ('G' + nickname.replace(/[^A-Za-z0-9]/g, '').toUpperCase()).slice(0, 10) || 'GARDEN'
}

function seedFromPot(p: PotView): Seed {
  const legs = p.legs.map((l) => ({ symbol: assetByMint(l.mint.toBase58())?.symbol ?? l.mint.toBase58().slice(0, 4), weightBps: l.weightBps }))
  return { id: p.indexMint.toBase58(), name: isPersonal(p) ? 'My own pot' : p.name, blurb: isPersonal(p) ? 'Only your money in it' : `$${p.symbol} on POTfolio`, legs, potMint: p.indexMint.toBase58(), theme: themeOf(p.legs.map((l) => ({ category: assetByMint(l.mint.toBase58())?.category, weightBps: l.weightBps }))) }
}

function LiveGarden({ owner, pots, markets }: { owner: string; pots: PotView[]; markets: MarketPayload | undefined }) {
  const { prefs, update } = useGardenPrefs(owner)
  const [selected, setSelected] = useState<string | null>(null)
  const seeds = useMemo(() => pots.filter((p) => !isPersonal(p)).map(seedFromPot), [pots])
  const { createPot } = usePotIndexActions()
  const usdc = useMyUsdcBalance()
  const planted = Object.entries(prefs.plants).filter(([, p]) => p.potMint && pots.some((x) => x.indexMint.toBase58() === p.potMint))
  const [vms, setVms] = useState<Record<string, PlantVM>>({})
  const plants = planted.map(([k]) => vms[k]).filter(Boolean) as PlantVM[]

  return (
    <>
      {planted.map(([key, p]) => (
        <LivePlantLoader
          key={key}
          plantKey={key}
          prefs={p}
          pot={pots.find((x) => x.indexMint.toBase58() === p.potMint)!}
          markets={markets}
          usdcBalance={usdc.data}
          onVm={(vm) => setVms((cur) => (cur[key] === vm ? cur : { ...cur, [key]: vm }))}
        />
      ))}
      <GardenGrid
        plants={plants}
        seeds={seeds}
        selected={selected}
        setSelected={setSelected}
        allowOwn
        onPlant={async (seed, nickname, own) => {
          let key = seed.id
          if (own) {
            const src = pots.find((x) => x.indexMint.toBase58() === seed.potMint)
            if (!src) throw new Error('That basket is not readable right now.')
            const res = await createPot({
              name: (PERSONAL_PREFIX + nickname).slice(0, 32),
              symbol: personalSymbol(nickname),
              legs: src.legs.map((l) => ({ mint: l.mint, weightBps: l.weightBps })),
            })
            key = res.indexMint.toBase58()
          }
          update((g) => ({ ...g, plants: { ...g.plants, [key]: { seedId: seed.id, potMint: key, nickname, plantedAt: nowS(), care: DEFAULT_CARE } } }))
          setSelected(key)
        }}
        onUpdate={(key, fn) => update((g) => ({ ...g, plants: { ...g.plants, [key]: fn(g.plants[key]) } }))}
        onRemove={(key) => update((g) => { const { [key]: _, ...rest } = g.plants; return { ...g, plants: rest } })}
        headline={
          <>
            <h2 className="font-display text-3xl font-semibold text-white">My garden</h2>
            <p className="mt-1 text-sm text-pot-muted">Every watering and harvest is a real devnet transaction. The plant&apos;s history is read back from the chain.</p>
          </>
        }
        extra={<div className="flex items-center gap-3 text-sm text-pot-muted"><span>{usdc.data != null ? `${usdc.data.toFixed(2)} test USDC` : ''}</span><DevnetFaucet compact /></div>}
      />
    </>
  )
}

/** Reads one live plant (history from chain, value from NAV) and reports its view model. Renders nothing. */
function LivePlantLoader({
  plantKey,
  prefs,
  pot,
  markets,
  usdcBalance,
  onVm,
}: {
  plantKey: string
  prefs: PlantPrefs
  pot: PotView
  markets: MarketPayload | undefined
  usdcBalance: number | undefined
  onVm: (vm: PlantVM) => void
}) {
  const { connection, pubkey } = usePotIndexProgram()
  const actions = usePotIndexActions()
  const stats = usePotStats(pot)
  const bal = useMyIndexBalance(pot)
  const history = useQuery<PlantHistory>({
    queryKey: ['pocket-garden', 'history', pot.indexMint.toBase58(), pubkey?.toBase58()],
    enabled: !!pubkey,
    queryFn: () => fetchPlantHistory(connection, pot, pubkey!),
    refetchInterval: 60_000,
  })
  const seed = useMemo(() => seedFromPot(pot), [pot])
  const h = history.data ?? { waterings: [], harvests: [], shares: 0, costUsd: 0 }
  const shares = bal.data != null ? bal.data / 1e6 : h.shares
  const indexPrice = stats.data?.indexPrice ?? 1
  const now = nowS()
  const move = potMove(seed.legs, markets?.bySymbol ?? {})
  const state = plantState({ waterings: h.waterings, harvests: h.harvests, costUsd: h.costUsd, valueUsd: shares * indexPrice, shares, schedule: prefs.care.schedule, now })
  const sig = `${history.dataUpdatedAt}:${bal.data}:${indexPrice}:${markets?.capturedAt}:${JSON.stringify(prefs)}:${usdcBalance}`

  useEffect(() => {
    onVm({
      key: plantKey,
      prefs,
      seedName: seed.name,
      legs: seed.legs,
      state,
      waterings: h.waterings,
      move,
      shares,
      now,
      demo: false,
      seed: drawSeed(pubkey?.toBase58() ?? '', pot.indexMint.toBase58(), seed.theme),
      owner: pubkey?.toBase58() ?? '',
      potKey: pot.indexMint.toBase58(),
      usdcBalance,
      water: async (amount) => {
        const chk = canWater(h.waterings, prefs.care, nowS(), amount)
        if (!chk.ok) throw new Error(chk.reason)
        const sigs = await actions.deposit(pot, amount, null)
        await history.refetch()
        return sigs[0] ?? null
      },
      harvest: async (f) => {
        const base = bal.data ?? Math.floor(h.shares * 1e6)
        const amt = f >= 1 ? base : Math.floor(base * f)
        if (!(amt > 0)) throw new Error('Nothing to harvest yet.')
        const sigs = await actions.exitUsdc(pot, amt)
        await history.refetch()
        return sigs[0] ?? null
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])
  return null
}

