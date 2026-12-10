'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AssetSnapshot, LabStatus, PoolFlag } from '@/lib/long-tail/types'
import type { LegQuote } from '@/lib/long-tail/jupiter-quote.server'
import {
  allocateBasket, bpsToPct, concentration, equalWeightsBps, formatCents, liquidityContext, LIQUIDITY_RULES,
  MAX_LEGS, MIN_LEGS, parsePctToBps, parseUsdToCents, quoteCheck, type LiquidityLevel,
} from '@/lib/long-tail/portfolio'
import { POOL_RULES } from '@/lib/long-tail/normalize'
import { age, NA, pct, price, shortMint, usdCompact, utc } from './format'

type Leg = { asset: AssetSnapshot; pct: string }
type Lookup = { state: 'idle' } | { state: 'loading'; mint: string } | { state: 'error'; message: string } | { state: 'done'; asset: AssetSnapshot }

const DEMO_BASKET: { symbol: string; pct: string }[] = [
  { symbol: 'SOL', pct: '50' },
  { symbol: 'JUP', pct: '30' },
  { symbol: 'Bonk', pct: '20' },
]

const FLAG_COPY: Record<PoolFlag, { label: string; title: string }> = {
  'new-pool': { label: 'New', title: `Pool created less than ${POOL_RULES.newPoolDays} days before the data was observed.` },
  'thin-reserve': { label: 'Thin', title: `Reserve below ${usdCompact(POOL_RULES.thinReserveUsd)}.` },
  'reserve-volume-mismatch': { label: 'Check reserve', title: `24h volume is below ${POOL_RULES.minTurnover * 100}% of a reserve above ${usdCompact(POOL_RULES.turnoverCheckFromUsd)}. Reported reserve may not reflect a real market.` },
}

const LEVEL_COPY: Record<LiquidityLevel, { label: string; cls: string }> = {
  ok: { label: 'Fits', cls: 'border-pot-green/50 text-pot-green' },
  watch: { label: 'Watch', cls: 'border-pot-amber/60 text-pot-amber' },
  high: { label: 'Large vs pool', cls: 'border-pot-accent/70 text-pot-accent' },
  unknown: { label: 'Unknown', cls: 'border-pot-border text-pot-muted' },
}

async function fetchAsset(mint: string): Promise<AssetSnapshot> {
  let res: Response
  try {
    res = await fetch('/api/long-tail/asset?mint=' + encodeURIComponent(mint), { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
  } catch (e) {
    throw new Error(e instanceof Error && e.name === 'TimeoutError' ? 'The request timed out. Try again.' : 'Network error. Check your connection and try again.')
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  if (res.ok) return body as unknown as AssetSnapshot
  if (res.status === 429) {
    const ra = res.headers.get('retry-after')
    throw new Error(`${body.error ?? 'Rate limit reached'}${ra ? ` (about ${ra}s)` : ''}.`)
  }
  throw new Error(body.error ?? `Lookup failed (HTTP ${res.status}).`)
}

export function PortfolioLab() {
  const [status, setStatus] = useState<LabStatus | null>(null)
  const [statusError, setStatusError] = useState(false)
  const [query, setQuery] = useState('')
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' })
  const [legs, setLegs] = useState<Leg[]>([])
  const [budget, setBudget] = useState('10,000')
  const [demoLoading, setDemoLoading] = useState(false)
  const [demoError, setDemoError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/long-tail/status', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setStatus)
      .catch(() => setStatusError(true))
  }, [])

  const search = useCallback(async (mint: string) => {
    const m = mint.trim()
    if (!m) return
    setQuery(m)
    setLookup({ state: 'loading', mint: m })
    try {
      setLookup({ state: 'done', asset: await fetchAsset(m) })
    } catch (e) {
      setLookup({ state: 'error', message: e instanceof Error ? e.message : 'Lookup failed.' })
    }
  }, [])

  const addLeg = (asset: AssetSnapshot) => {
    setLegs(prev => {
      if (prev.length >= MAX_LEGS || prev.some(l => l.asset.mint === asset.mint)) return prev
      const next = [...prev, { asset, pct: '0' }]
      const eq = equalWeightsBps(next.length)
      return next.map((l, i) => ({ ...l, pct: bpsToPct(eq[i]) }))
    })
  }

  const loadDemo = async () => {
    if (!status) return
    setDemoLoading(true)
    setDemoError(null)
    try {
      const picks = DEMO_BASKET.map(d => ({ ...d, mint: status.demoMints.find(m => m.symbol === d.symbol)?.mint })).filter(d => d.mint)
      const assets = await Promise.all(picks.map(p => fetchAsset(p.mint!)))
      setLegs(assets.map((asset, i) => ({ asset, pct: picks[i].pct })))
      setLookup({ state: 'done', asset: assets[0] })
      setQuery(assets[0].mint)
    } catch (e) {
      setDemoError(e instanceof Error ? e.message : 'Could not load the demo basket.')
    } finally {
      setDemoLoading(false)
    }
  }

  const sim = useMemo(() => simulate(legs, budget), [legs, budget])
  const current = lookup.state === 'done' ? lookup.asset : null
  const inBasket = current ? legs.some(l => l.asset.mint === current.mint) : false

  return (
    <div className="space-y-8">
      <ModeBar status={status} statusError={statusError} />

      {/* 1. Lookup */}
      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-white">1. Look up a Solana token</h2>
        <p className="mt-1 text-sm text-pot-muted">Paste a mint address. Portfolio Lab reads token and pool data from the CoinGecko onchain API.</p>
        <form
          className="mt-4 flex flex-col gap-3 sm:flex-row"
          onSubmit={e => { e.preventDefault(); void search(query) }}
        >
          <input
            className="input flex-1 font-mono text-sm"
            placeholder="Mint address, e.g. JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"
            value={query}
            onChange={e => setQuery(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            aria-label="Solana mint address"
          />
          <button className="btn-primary whitespace-nowrap" type="submit" disabled={lookup.state === 'loading' || !query.trim()}>
            {lookup.state === 'loading' ? 'Looking up…' : 'Look up'}
          </button>
        </form>
        {status && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-pot-muted">
            <span>{status.mode === 'snapshot' ? 'Tokens in the snapshot:' : 'Try:'}</span>
            {status.demoMints.map(d => (
              <button key={d.mint} type="button" onClick={() => void search(d.mint)}
                className="rounded-full border border-pot-border px-3 py-1 font-mono transition hover:border-pot-muted/60 hover:text-white">
                {d.symbol}
              </button>
            ))}
            <button type="button" onClick={() => void loadDemo()} disabled={demoLoading}
              className="rounded-full border border-pot-accent/60 px-3 py-1 text-pot-accent transition hover:bg-pot-accent/10">
              {demoLoading ? 'Loading…' : 'Load demo basket (SOL / JUP / BONK)'}
            </button>
          </div>
        )}
        {demoError && <ErrorNote message={demoError} />}
        {lookup.state === 'error' && <ErrorNote message={lookup.message} />}
      </section>

      {current && (
        <AssetPanel
          asset={current}
          canAdd={!inBasket && legs.length < MAX_LEGS}
          addHint={inBasket ? 'Already in basket' : legs.length >= MAX_LEGS ? `Basket holds up to ${MAX_LEGS} assets` : null}
          onAdd={() => addLeg(current)}
        />
      )}

      {/* 3. Basket */}
      <section className="card p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">3. Build the basket</h2>
            <p className="mt-1 text-sm text-pot-muted">{MIN_LEGS} to {MAX_LEGS} unique assets. Weights must add up to exactly 100%.</p>
          </div>
          <label className="text-sm text-pot-muted">
            Budget (USD)
            <input className="input mt-1 block w-40 font-mono" value={budget} onChange={e => setBudget(e.target.value)} inputMode="decimal" aria-label="Budget in USD" />
          </label>
        </div>

        {legs.length === 0 ? (
          <p className="mt-6 rounded-lg border border-dashed border-pot-border p-6 text-center text-sm text-pot-muted">
            No assets yet. Look up a token above and press <span className="text-white">Add to basket</span>, or load the demo basket.
          </p>
        ) : (
          <>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-pot-muted">
                  <tr>
                    <th className="py-2 pr-3 font-normal">Asset</th>
                    <th className="py-2 pr-3 font-normal">Weight %</th>
                    <th className="py-2 pr-3 text-right font-normal">Amount</th>
                    <th className="py-2 pr-3 text-right font-normal" title="Simulated amount divided by the reserve of the deepest pool without data-quality flags">vs deepest clean pool</th>
                    <th className="py-2 pr-3 font-normal">Liquidity context</th>
                    <th className="py-2 font-normal" />
                  </tr>
                </thead>
                <tbody>
                  {legs.map((l, i) => {
                    const row = sim.ok ? sim.rows[i] : null
                    return (
                      <tr key={l.asset.mint} className="border-t border-pot-border">
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold text-white">{l.asset.symbol ?? shortMint(l.asset.mint)}</span>
                          <span className="ml-2 font-mono text-xs text-pot-muted">{shortMint(l.asset.mint)}</span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <input
                            className="input w-24 py-1 font-mono"
                            value={l.pct}
                            inputMode="decimal"
                            aria-label={`Weight for ${l.asset.symbol ?? l.asset.mint}`}
                            onChange={e => setLegs(prev => prev.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))}
                          />
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-white">{row ? formatCents(row.amountMinor) : '–'}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{row ? pct(row.liquidity.share, 3) : '–'}</td>
                        <td className="py-2.5 pr-3">
                          {row ? (
                            <span className={`rounded-full border px-2 py-0.5 text-xs ${LEVEL_COPY[row.liquidity.level].cls}`}
                              title={row.liquidity.pool ? `Deepest clean pool: ${row.liquidity.pool.name ?? row.liquidity.pool.address} on ${row.liquidity.pool.dex ?? 'unknown DEX'}, reserve ${usdCompact(row.liquidity.pool.reserveUsd)}` : 'No pool without data-quality flags'}>
                              {LEVEL_COPY[row.liquidity.level].label}
                            </span>
                          ) : '–'}
                        </td>
                        <td className="py-2.5 text-right">
                          <button type="button" className="text-xs text-pot-muted hover:text-white" onClick={() => setLegs(prev => prev.filter((_, j) => j !== i))}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <button type="button" className="btn-secondary px-3 py-1 text-sm"
                onClick={() => { const eq = equalWeightsBps(legs.length); setLegs(prev => prev.map((l, i) => ({ ...l, pct: bpsToPct(eq[i]) }))) }}>
                Equal weights
              </button>
              <WeightSum legs={legs} />
            </div>
          </>
        )}
      </section>

      {/* 4. Result */}
      <ResultPanel sim={sim} legs={legs} status={status} />
      {sim.ok && <RouteCheck sim={sim} legs={legs} />}
    </div>
  )
}

/* ───────────────────────────── simulation ───────────────────────────── */

type SimRow = { amountMinor: bigint; liquidity: ReturnType<typeof liquidityContext> }
type Sim =
  | { ok: false; error: string | null }
  | { ok: true; rows: SimRow[]; budgetCents: bigint; totalCents: bigint; weightBps: number[]; conc: ReturnType<typeof concentration> }

function simulate(legs: Leg[], budget: string): Sim {
  if (legs.length === 0) return { ok: false, error: null }
  if (legs.length < MIN_LEGS) return { ok: false, error: `Add at least ${MIN_LEGS} assets.` }
  let budgetCents: bigint
  try { budgetCents = parseUsdToCents(budget) } catch (e) { return { ok: false, error: (e as Error).message } }
  let weightBps: number[]
  try { weightBps = legs.map(l => parsePctToBps(l.pct)) } catch (e) { return { ok: false, error: (e as Error).message } }
  if (weightBps.some(w => w <= 0)) return { ok: false, error: 'Every asset needs a weight above 0%. Remove assets you do not want.' }
  const sum = weightBps.reduce((a, b) => a + b, 0)
  if (sum !== 10000) return { ok: false, error: `Weights add up to ${bpsToPct(sum)}%. They must total exactly 100%.` }
  try {
    const alloc = allocateBasket(budgetCents, legs.map((l, i) => ({ mint: l.asset.mint, weightBps: weightBps[i] })))
    const rows = alloc.map((a, i) => ({ amountMinor: a.amountMinor, liquidity: liquidityContext(Number(a.amountMinor) / 100, legs[i].asset.pools) }))
    return {
      ok: true, rows, budgetCents, weightBps,
      totalCents: alloc.reduce((s, a) => s + a.amountMinor, 0n),
      conc: concentration(alloc),
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/* ───────────────────────────── pieces ───────────────────────────── */

function ModeBar({ status, statusError }: { status: LabStatus | null; statusError: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {status ? (
        status.mode === 'live' ? (
          <span className="rounded-full border border-pot-green/60 px-3 py-1 text-pot-green">Live · CoinGecko onchain API</span>
        ) : (
          <span className="rounded-full border border-pot-amber/60 px-3 py-1 text-pot-amber" title="Recorded CoinGecko onchain responses. Live data turns on when the server has an API key.">
            Snapshot · CoinGecko onchain data recorded {utc(status.snapshotCapturedAt)}
          </span>
        )
      ) : statusError ? (
        <span className="rounded-full border border-pot-accent/60 px-3 py-1 text-pot-accent">Data status unavailable</span>
      ) : (
        <span className="rounded-full border border-pot-border px-3 py-1 text-pot-muted">Checking data source…</span>
      )}
      <span className="rounded-full border border-pot-border px-3 py-1 text-pot-muted">Simulation only · no wallet, no trades, no vault changes</span>
    </div>
  )
}

function ErrorNote({ message }: { message: string }) {
  return <p role="alert" className="mt-3 rounded-lg border border-pot-accent/50 bg-pot-accent/10 px-3 py-2 text-sm text-pot-ink">{message}</p>
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-pot-border p-3" title={hint}>
      <p className="text-xs uppercase tracking-wider text-pot-muted">{label}</p>
      <p className="mt-1 font-mono text-lg text-white">{value}</p>
    </div>
  )
}

function Attribution({ asset }: { asset: AssetSnapshot }) {
  return (
    <p className="text-xs text-pot-muted">
      {asset.source === 'coingecko-onchain' ? 'Live' : 'Recorded snapshot'} · observed {utc(asset.observedAt)} ·{' '}
      Data provided by{' '}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener noreferrer" className="underline hover:text-white">CoinGecko</a>
      {' '}·{' '}
      <a href={`https://www.geckoterminal.com/solana/tokens/${asset.mint}`} target="_blank" rel="noopener noreferrer" className="underline hover:text-white">View on GeckoTerminal</a>
    </p>
  )
}

function AssetPanel({ asset, canAdd, addHint, onAdd }: { asset: AssetSnapshot; canAdd: boolean; addHint: string | null; onAdd: () => void }) {
  const flagged = asset.pools.filter(p => p.flags.length > 0).length
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-accent">2. Token and pools</p>
          <h2 className="mt-1 font-display text-3xl font-semibold text-white">
            {asset.symbol ?? 'Unknown symbol'} <span className="text-lg font-normal text-pot-muted">{asset.name ?? ''}</span>
          </h2>
          <p className="mt-1 break-all font-mono text-xs text-pot-muted">{asset.mint}</p>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <button type="button" className="btn-primary whitespace-nowrap" onClick={onAdd} disabled={!canAdd}>Add to basket</button>
          {addHint && <span className="text-xs text-pot-muted">{addHint}</span>}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Metric label="Price" value={price(asset.priceUsd)} />
        <Metric label="Market cap" value={usdCompact(asset.marketCapUsd)} hint={asset.marketCapUsd === null ? 'CoinGecko returns no market cap for unverified tokens. Not replaced with FDV.' : undefined} />
        <Metric label="FDV" value={usdCompact(asset.fdvUsd)} />
        <Metric label="24h volume" value={usdCompact(asset.volume24hUsd)} />
        <Metric label="Total reserve" value={usdCompact(asset.totalReserveUsd)} hint="Sum across all pools reported by CoinGecko, including flagged ones." />
      </div>

      <SafetyRow asset={asset} />

      <h3 className="mt-6 text-sm font-semibold text-white">Top pools <span className="font-normal text-pot-muted">· reserve and volume are pool information, not executable liquidity</span></h3>
      {asset.pools.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-pot-border p-4 text-sm text-pot-muted">
          CoinGecko lists no pools for this token on Solana. Liquidity is unknown, so the basket will show it as Unknown.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-pot-muted">
              <tr>
                <th className="py-2 pr-3 font-normal">Pair</th>
                <th className="py-2 pr-3 font-normal">DEX</th>
                <th className="py-2 pr-3 text-right font-normal">Reserve</th>
                <th className="py-2 pr-3 text-right font-normal">24h volume</th>
                <th className="py-2 pr-3 text-right font-normal" title="24h volume divided by reserve">Turnover</th>
                <th className="py-2 pr-3 text-right font-normal">Age</th>
                <th className="py-2 font-normal">Checks</th>
              </tr>
            </thead>
            <tbody>
              {asset.pools.map(p => (
                <tr key={p.address} className="border-t border-pot-border">
                  <td className="py-2 pr-3 text-white">{p.name ?? shortMint(p.address)}</td>
                  <td className="py-2 pr-3 text-pot-muted">{p.dex ?? NA}</td>
                  <td className="py-2 pr-3 text-right font-mono">{usdCompact(p.reserveUsd)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{usdCompact(p.volume24hUsd)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{p.reserveUsd && p.volume24hUsd !== null ? pct(p.volume24hUsd / p.reserveUsd, p.volume24hUsd / p.reserveUsd < 0.01 ? 2 : 1) : NA}</td>
                  <td className="py-2 pr-3 text-right font-mono text-pot-muted">{age(p.createdAt, asset.observedAt)}</td>
                  <td className="py-2">
                    {p.flags.length === 0 ? (
                      <span className="text-xs text-pot-green">OK</span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {p.flags.map(f => (
                          <span key={f} title={FLAG_COPY[f].title} className="rounded-full border border-pot-amber/60 px-2 py-0.5 text-xs text-pot-amber">{FLAG_COPY[f].label}</span>
                        ))}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {flagged > 0 && (
            <p className="mt-2 text-xs text-pot-amber">
              {flagged} of {asset.pools.length} pools carry a data-quality flag and are left out of the basket’s liquidity context. Hover a flag for details.
            </p>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-pot-muted">Checks, flags and liquidity labels are computed by PotBot from CoinGecko data. They are not CoinGecko fields and not advice.</p>
      <div className="mt-2"><Attribution asset={asset} /></div>
    </section>
  )
}

function SafetyRow({ asset }: { asset: AssetSnapshot }) {
  const s = asset.safety
  if (!s) {
    return <p className="mt-4 text-xs text-pot-muted">Token checks (mint and freeze authority, holders, GT Score) are unavailable for this token right now.</p>
  }
  const auth = (v: 'yes' | 'no' | null) => (v === null ? NA : v === 'yes' ? 'Enabled' : 'Renounced')
  const warn = 'border-pot-accent/60'
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-white">Token checks <span className="font-normal text-pot-muted">· CoinGecko onchain token info</span></h3>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className={`rounded-lg border p-3 ${s.mintAuthority === 'yes' ? warn : 'border-pot-border'}`} title="Enabled means new supply can still be minted, diluting holders.">
          <p className="text-xs uppercase tracking-wider text-pot-muted">Mint authority</p>
          <p className={`mt-1 font-mono text-lg ${s.mintAuthority === 'yes' ? 'text-pot-accent' : 'text-white'}`}>{auth(s.mintAuthority)}</p>
        </div>
        <div className={`rounded-lg border p-3 ${s.freezeAuthority === 'yes' ? warn : 'border-pot-border'}`} title="Enabled means holder token accounts can be frozen.">
          <p className="text-xs uppercase tracking-wider text-pot-muted">Freeze authority</p>
          <p className={`mt-1 font-mono text-lg ${s.freezeAuthority === 'yes' ? 'text-pot-accent' : 'text-white'}`}>{auth(s.freezeAuthority)}</p>
        </div>
        <Metric label="Holders" value={s.holdersCount === null ? NA : s.holdersCount.toLocaleString('en-US')} />
        <div className={`rounded-lg border p-3 ${s.top10HoldersPct !== null && s.top10HoldersPct >= TOP10_WARN_PCT ? 'border-pot-amber/60' : 'border-pot-border'}`} title="Share of supply held by the 10 largest holder accounts, which include pools, exchanges and program accounts.">
          <p className="text-xs uppercase tracking-wider text-pot-muted">Top 10 holders</p>
          <p className="mt-1 font-mono text-lg text-white">{s.top10HoldersPct === null ? NA : s.top10HoldersPct.toFixed(1) + '%'}</p>
        </div>
        <Metric label="GT Score" value={s.gtScore === null ? NA : s.gtScore.toFixed(1) + ' / 100'} hint="GeckoTerminal trust score from CoinGecko onchain data." />
      </div>
    </div>
  )
}

// Top-10 holders include pools, exchanges and program accounts, so only very high concentration is called out.
const TOP10_WARN_PCT = 80

function legWarnings(a: AssetSnapshot): string[] {
  const w: string[] = []
  if (a.safety?.mintAuthority === 'yes') w.push('mint authority enabled')
  if (a.safety?.freezeAuthority === 'yes') w.push('freeze authority enabled')
  if (a.safety?.isHoneypot === true) w.push('flagged as honeypot')
  if (a.safety?.top10HoldersPct != null && a.safety.top10HoldersPct >= TOP10_WARN_PCT) w.push(`top 10 holders own ${a.safety.top10HoldersPct.toFixed(0)}%`)
  return w
}

function WeightSum({ legs }: { legs: Leg[] }) {
  let sum = 0
  let bad = false
  for (const l of legs) {
    try { sum += parsePctToBps(l.pct) } catch { bad = true }
  }
  if (bad) return <span className="text-pot-accent">Fix the weight inputs (numbers, up to two decimals).</span>
  const exact = sum === 10000
  return (
    <span className={exact ? 'text-pot-green' : 'text-pot-accent'}>
      Total weight {bpsToPct(sum)}%{exact ? ' ✓' : ` · ${sum < 10000 ? bpsToPct(10000 - sum) + '% left' : bpsToPct(sum - 10000) + '% over'}`}
    </span>
  )
}

function ResultPanel({ sim, legs, status }: { sim: Sim; legs: Leg[]; status: LabStatus | null }) {
  if (!sim.ok) {
    return (
      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-white">4. Result</h2>
        {sim.error ? <ErrorNote message={sim.error} /> : <p className="mt-2 text-sm text-pot-muted">Add two or more assets to see the split and concentration.</p>}
      </section>
    )
  }
  const largestIdx = sim.weightBps.indexOf(sim.conc.largestWeightBps)
  const largest = legs[largestIdx]?.asset.symbol ?? NA
  const balanced = sim.totalCents === sim.budgetCents
  const highLegs = sim.rows.filter(r => r.liquidity.level === 'high').length
  const unknownLegs = sim.rows.filter(r => r.liquidity.level === 'unknown').length
  const sources = new Set(legs.map(l => l.asset.source))
  const oldest = legs.reduce((min, l) => (l.asset.observedAt < min ? l.asset.observedAt : min), legs[0].asset.observedAt)

  return (
    <section className="card border-pot-accent/40 p-5 sm:p-6">
      <h2 className="font-display text-2xl font-semibold text-white">4. Result</h2>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Allocated" value={formatCents(sim.totalCents)} hint="Sum of rounded per-asset amounts" />
        <Metric label="Largest weight" value={`${bpsToPct(sim.conc.largestWeightBps)}% ${largest}`} />
        <Metric label="HHI" value={sim.conc.hhi.toFixed(4)} hint={`Herfindahl-Hirschman index of weights. ${(1 / legs.length).toFixed(4)} = equal weights across ${legs.length}, 1 = single asset.`} />
        <Metric label="Effective assets" value={sim.conc.effectiveAssets.toFixed(2)} hint="1 / HHI: the number of equally weighted assets this basket behaves like." />
      </div>
      <ul className="mt-4 space-y-1 text-sm">
        <li className={balanced ? 'text-pot-green' : 'text-pot-accent'}>
          {balanced ? '✓' : '✗'} Rounded amounts sum to the budget: {formatCents(sim.totalCents)} of {formatCents(sim.budgetCents)}
        </li>
        <li className="text-pot-green">✓ Weights total exactly 100%</li>
        {highLegs > 0 && (
          <li className="text-pot-accent">
            {highLegs} asset{highLegs > 1 ? 's are' : ' is'} at least {pct(LIQUIDITY_RULES.highShare, 0)} of its deepest clean pool reserve. A real buy would likely move the price.
          </li>
        )}
        {legs.map(l => ({ l, w: legWarnings(l.asset) })).filter(x => x.w.length > 0).map(({ l, w }) => (
          <li key={l.asset.mint} className="text-pot-amber">{l.asset.symbol ?? shortMint(l.asset.mint)}: {w.join(', ')}.</li>
        ))}
        {unknownLegs > 0 && <li className="text-pot-amber">{unknownLegs} asset{unknownLegs > 1 ? 's have' : ' has'} no pool without flags, so liquidity is unknown.</li>}
      </ul>
      <p className="mt-4 text-xs text-pot-muted">
        Source: {sources.has('coingecko-onchain') ? 'CoinGecko onchain API (live)' : ''}{sources.size > 1 ? ' and ' : ''}
        {sources.has('coingecko-onchain-snapshot') ? `CoinGecko onchain snapshot recorded ${utc(status?.snapshotCapturedAt ?? oldest)}` : ''}
        {' '}· oldest data observed {utc(oldest)}. Mode: simulation. Amounts are a USD split of the budget, not quotes, and nothing is bought.
        Liquidity context compares each amount with the deepest pool that has no data-quality flag
        ({pct(LIQUIDITY_RULES.watchShare, 1)}+ = Watch, {pct(LIQUIDITY_RULES.highShare, 0)}+ = Large vs pool).
      </p>
    </section>
  )
}

/* ───────────────────────────── Jupiter route check ───────────────────────────── */

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
type QuoteState = { key: string; state: 'loading' } | { key: string; state: 'error'; message: string } | { key: string; state: 'done'; quote: LegQuote }

function RouteCheck({ sim, legs }: { sim: Extract<Sim, { ok: true }>; legs: Leg[] }) {
  const [quotes, setQuotes] = useState<Record<string, QuoteState>>({})
  const keys = legs.map((l, i) => `${l.asset.mint}:${sim.rows[i].amountMinor}`)
  const running = keys.some(k => quotes[k]?.state === 'loading')
  const anyCurrent = keys.some(k => quotes[k])

  const run = async () => {
    const jobs = legs.map((l, i) => ({ key: keys[i], mint: l.asset.mint, cents: sim.rows[i].amountMinor }))
    setQuotes(prev => ({ ...prev, ...Object.fromEntries(jobs.filter(j => j.mint !== USDC).map(j => [j.key, { key: j.key, state: 'loading' as const }])) }))
    for (const j of jobs) {
      if (j.mint === USDC) continue
      let next: QuoteState
      try {
        const res = await fetch(`/api/long-tail/quote?mint=${encodeURIComponent(j.mint)}&usdCents=${j.cents}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
        const body = await res.json().catch(() => ({}))
        next = res.ok ? { key: j.key, state: 'done', quote: body as LegQuote } : { key: j.key, state: 'error', message: (body as { error?: string }).error ?? `HTTP ${res.status}` }
      } catch (e) {
        next = { key: j.key, state: 'error', message: e instanceof Error && e.name === 'TimeoutError' ? 'Timed out' : 'Network error' }
      }
      setQuotes(prev => ({ ...prev, [j.key]: next }))
    }
  }

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-white">5. Check real routes</h2>
          <p className="mt-1 max-w-[40em] text-sm text-pot-muted">
            Ask Jupiter on Solana mainnet how each leg would fill from USDC at its simulated size. Read-only: quotes are requested without a wallet, so no transaction exists to sign.
          </p>
        </div>
        <button type="button" className="btn-secondary whitespace-nowrap" disabled={running} onClick={() => void run()}>
          {running ? 'Quoting…' : anyCurrent ? 'Re-check routes' : 'Check routes on Jupiter'}
        </button>
      </div>
      {anyCurrent && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-pot-muted">
              <tr>
                <th className="py-2 pr-3 font-normal">Asset</th>
                <th className="py-2 pr-3 text-right font-normal">Amount</th>
                <th className="py-2 pr-3 text-right font-normal">Price impact</th>
                <th className="py-2 pr-3 text-right font-normal" title="USD spent divided by tokens received">Route price</th>
                <th className="py-2 pr-3 text-right font-normal" title="Route price compared with the CoinGecko price shown above">vs CoinGecko</th>
                <th className="py-2 font-normal">Route</th>
              </tr>
            </thead>
            <tbody>
              {legs.map((l, i) => {
                const q = quotes[keys[i]]
                const check = q?.state === 'done' ? quoteCheck(sim.rows[i].amountMinor, q.quote.outAmountAtomic, l.asset.decimals, l.asset.priceUsd) : null
                const impact = q?.state === 'done' ? q.quote.priceImpact : null
                return (
                  <tr key={l.asset.mint} className="border-t border-pot-border">
                    <td className="py-2.5 pr-3 font-semibold text-white">{l.asset.symbol ?? shortMint(l.asset.mint)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatCents(sim.rows[i].amountMinor)}</td>
                    {l.asset.mint === USDC ? (
                      <td colSpan={4} className="py-2.5 text-pot-muted">No swap needed: the budget is already USDC.</td>
                    ) : !q ? (
                      <td colSpan={4} className="py-2.5 text-pot-muted">Amount changed. Re-check routes.</td>
                    ) : q.state === 'loading' ? (
                      <td colSpan={4} className="py-2.5 text-pot-muted">Quoting…</td>
                    ) : q.state === 'error' ? (
                      <td colSpan={4} className="py-2.5 text-pot-accent">{q.message}</td>
                    ) : (
                      <>
                        <td className={`py-2.5 pr-3 text-right font-mono ${impact !== null && impact >= 0.01 ? 'text-pot-accent' : impact !== null && impact >= 0.002 ? 'text-pot-amber' : 'text-pot-green'}`}>{pct(impact, 3)}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{price(check?.executablePriceUsd ?? null)}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{check?.deviation == null ? NA : (check.deviation >= 0 ? '+' : '') + pct(check.deviation, 2)}</td>
                        <td className="py-2.5 text-xs text-pot-muted">{q.quote.routeLabels.join(' → ') || NA}</td>
                      </>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-pot-muted">
            Quotes: Jupiter Swap API (read-only, mainnet), valid only at the moment requested. "vs CoinGecko" compares with the CoinGecko price observed for that token{legs.some(l => l.asset.source === 'coingecko-onchain-snapshot') ? ', which in snapshot mode is older than the quote, so the gap includes price movement' : ''}.
          </p>
        </div>
      )}
    </section>
  )
}
