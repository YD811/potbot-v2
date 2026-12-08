'use client'

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PotView } from '@/lib/pot-index/client'
import { usePotIndexProgram } from '@/hooks/usePotIndex'
import { legColor } from '@/components/pot-index/CompositionBar'
import { usdCompact, price as fmtPrice, utc } from '@/components/long-tail/format'
import { coingeckoUrl } from '@/lib/pot-analytics/coingecko-ids'
import { computePosition, rebase } from '@/lib/pot-analytics/compute'
import { fetchWalletLedger } from '@/lib/pot-analytics/ledger'
import { WINDOWS, type AnalyticsResponse, type PricePoint, type Window } from '@/lib/pot-analytics/types'

export interface PotLiveStats {
  indexPrice: number
  legs: number[] // raw leg balances
  legsUsd: number[] // Pyth-valued
}

const sign = (v: number) => (v >= 0 ? '+' : '−')
function pct(v: number | null | undefined, d = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return `${sign(v)}${Math.abs(v).toFixed(d)}%`
}
function usd(v: number | null | undefined, signed = false) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const s = Math.abs(v).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2 })
  return signed ? `${sign(v)}${s}` : s
}
const tone = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? 'text-pot-muted' : v >= 0 ? 'text-pot-green' : 'text-pot-accent')

function CoinGeckoCredit({ observedAt }: { observedAt?: string | null }) {
  return (
    <p className="font-mono text-[11px] text-pot-muted">
      Market data by{' '}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener noreferrer" className="underline hover:text-white">CoinGecko</a>
      {observedAt ? ` · ${utc(observedAt)}` : ''}
    </p>
  )
}

function Lines({ series, height = 180 }: { series: { pts: PricePoint[]; color: string; label: string; dashed?: boolean }[]; height?: number }) {
  const width = 640
  const all = series.flatMap((s) => s.pts)
  if (all.length < 2) return null
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  let y0 = Math.min(...ys, 100)
  let y1 = Math.max(...ys, 100)
  if (y1 - y0 < 0.5) {
    y0 -= 0.25
    y1 += 0.25
  }
  const pad = 8
  const sx = (x: number) => pad + ((x - x0) / Math.max(1, x1 - x0)) * (width - 2 * pad)
  const sy = (y: number) => height - pad - ((y - y0) / (y1 - y0)) * (height - 2 * pad)
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-44 w-full" role="img" aria-label="Basket vs SOL vs USDC, rebased to 100">
        <line x1={pad} x2={width - pad} y1={sy(100)} y2={sy(100)} stroke="currentColor" className="text-pot-border" strokeDasharray="4 4" />
        {series.map((s) =>
          s.pts.length > 1 ? (
            <path
              key={s.label}
              d={s.pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`).join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? '6 5' : undefined}
              vectorEffect="non-scaling-stroke"
            />
          ) : null,
        )}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 font-mono text-[11px] text-pot-muted">
        {series.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0 w-4 border-t border-dashed border-pot-muted" />USDC = 100</span>
      </div>
    </div>
  )
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="text-pot-muted">—</span>
  const w = 96
  const h = 28
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const r = hi - lo || 1
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)} ${(h - ((v - lo) / r) * h).toFixed(1)}`).join(' ')
  const up = values[values.length - 1] >= values[0]
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-7 w-24" aria-hidden>
      <path d={d} fill="none" stroke={up ? 'var(--c-brand-green, #9CCB6E)' : 'var(--c-accent, #E07A4F)'} strokeWidth={1.5} />
    </svg>
  )
}

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-pot-border bg-pot-card p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-white">{title}</h2>
        {right}
      </div>
      {children}
    </div>
  )
}

function Kpi({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-pot-border px-4 py-3">
      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-pot-muted">{label}</p>
      <p className={`mt-1 font-display text-xl font-semibold tabular-nums ${cls ?? 'text-white'}`}>{value}</p>
      {sub && <p className="text-xs text-pot-muted">{sub}</p>}
    </div>
  )
}

/**
 * Full analytics for one POTFolio: how the basket moved and which asset drove it (CoinGecko
 * history), market data for every asset inside (CoinGecko), and the connected wallet's position
 * from its own on-chain deposits and exits.
 */
export function PotAnalytics({ pot, stats }: { pot: PotView; stats?: PotLiveStats }) {
  const mint = pot.indexMint.toBase58()
  const [win, setWin] = useState<Window['key']>('30d')
  const a = useQuery({
    queryKey: ['pot-analytics', mint],
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const r = await fetch(`/api/pot-analytics/${mint}`)
      if (!r.ok) throw new Error('analytics unavailable')
      return (await r.json()) as AnalyticsResponse
    },
  })
  const { connection, pubkey } = usePotIndexProgram()
  const ledger = useQuery({
    queryKey: ['pot-analytics', 'ledger', mint, pubkey?.toBase58()],
    enabled: !!pubkey,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: () => fetchWalletLedger(connection, pot, pubkey!),
  })

  const data = a.data
  const live = data?.mode === 'live'
  const w = data?.windows.find((x) => x.key === win)
  const span = WINDOWS.find((x) => x.key === win)!.seconds

  const chart = useMemo(() => {
    if (!data || !live) return []
    const from = Math.floor(Date.now() / 1000) - span
    return [
      { pts: rebase(data.basket, from), color: 'var(--c-brand-green, #9CCB6E)', label: `$${pot.symbol} basket` },
      { pts: rebase(data.sol.history, from), color: '#A78BFA', label: 'SOL' },
    ]
  }, [data, live, span, pot.symbol])

  const position = useMemo(() => {
    if (!ledger.data || ledger.data.length === 0 || !stats) return null
    return computePosition({
      events: ledger.data,
      indexPrice: stats.indexPrice,
      sol: data?.sol.history ?? [],
      legs: pot.legs.map((l, i) => {
        const leg = data?.legs.find((x) => x.mint === l.mint.toBase58())
        const amount = stats.legs[i] / 10 ** l.decimals
        return {
          mint: l.mint.toBase58(),
          symbol: leg?.symbol ?? l.mint.toBase58().slice(0, 4),
          unitsPerShare: leg?.unitsPerShare ?? 0,
          history: leg?.history ?? [],
          priceNow: amount > 0 ? stats.legsUsd[i] / amount : null,
        }
      }),
    })
  }, [ledger.data, stats, data, pot.legs])

  const legIndex = (m: string) => pot.legs.findIndex((l) => l.mint.toBase58() === m)
  const maxPp = Math.max(0.0001, ...(w?.contributions.map((c) => Math.abs(c.pp)) ?? [0]))

  return (
    <div className="space-y-6" id="analytics">
      {/* Growth and attribution */}
      <Card
        title="Growth and what drove it"
        right={
          <div className="flex gap-1 font-mono text-[11px]">
            {WINDOWS.map((x) => (
              <button key={x.key} onClick={() => setWin(x.key)} className={`rounded-full px-2.5 py-1 uppercase tracking-[0.1em] ${win === x.key ? 'bg-white text-black' : 'text-pot-muted hover:text-white'}`}>
                {x.key}
              </button>
            ))}
          </div>
        }
      >
        {a.isLoading && <p className="mt-4 text-sm text-pot-muted">Loading market data…</p>}
        {a.isError && <p className="mt-4 text-sm text-pot-muted">Analytics could not be loaded. On-chain data above is unaffected.</p>}
        {data && !live && <p className="mt-4 text-sm text-pot-muted">{data.offReason ?? 'Market data is off.'} Growth by asset needs CoinGecko history. Nothing is estimated in its place.</p>}
        {data && live && w && (
          <>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <Kpi label={`$${pot.symbol} basket`} value={pct(w.basketPct)} cls={tone(w.basketPct)} sub={w.partial ? 'some assets lack history' : undefined} />
              <Kpi label="SOL" value={pct(w.solPct)} cls={tone(w.solPct)} />
              <Kpi label="USDC" value="0.00%" cls="text-pot-muted" />
            </div>
            <div className="mt-5">
              <Lines series={chart} />
            </div>
            <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.12em] text-pot-muted">Contribution to the move, percentage points</p>
            <ul className="mt-2 space-y-2">
              {w.contributions.map((c) => {
                const i = legIndex(c.mint)
                return (
                  <li key={c.mint} className="grid grid-cols-[64px_1fr_72px_72px] items-center gap-3 text-sm">
                    <span className="font-mono text-white">{c.symbol}</span>
                    <div className="relative h-2.5 rounded-full bg-pot-border/25">
                      <div className="absolute top-0 h-full rounded-full" style={{ left: c.pp >= 0 ? '50%' : `${50 - (Math.abs(c.pp) / maxPp) * 50}%`, width: `${(Math.abs(c.pp) / maxPp) * 50}%`, background: legColor(i >= 0 ? i : 0) }} />
                      <div className="absolute left-1/2 top-[-3px] h-[calc(100%+6px)] w-px bg-pot-muted/50" />
                    </div>
                    <span className={`text-right font-mono tabular-nums ${tone(c.pp)}`}>{c.pp >= 0 ? '+' : '−'}{Math.abs(c.pp).toFixed(2)} pp</span>
                    <span className={`text-right font-mono text-xs tabular-nums ${tone(c.changePct)}`}>{pct(c.changePct, 1)}</span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-4 text-xs text-pot-muted">
              Today&apos;s basket behind one ${pot.symbol} valued at CoinGecko prices over the window. It shows what the current mix did, not the recorded token price (that is the chart above). Contributions add up to the basket move; cash counts as flat.
            </p>
          </>
        )}
        <div className="mt-3"><CoinGeckoCredit observedAt={data?.observedAt} /></div>
      </Card>

      {/* Assets inside, market data */}
      <Card title="Assets inside, market view" right={<span className="font-mono text-xs uppercase tracking-[0.12em] text-pot-muted">CoinGecko</span>}>
        {data && !live && <p className="mt-4 text-sm text-pot-muted">{data.offReason ?? 'Market data is off.'}</p>}
        {data && live && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="font-mono text-[10px] uppercase tracking-[0.12em] text-pot-muted">
                  <th className="pb-2 text-left font-normal">Asset</th>
                  <th className="pb-2 text-right font-normal">Price</th>
                  <th className="pb-2 text-right font-normal">24h</th>
                  <th className="pb-2 text-right font-normal">7d</th>
                  <th className="pb-2 text-right font-normal">30d</th>
                  <th className="pb-2 text-right font-normal">1y</th>
                  <th className="pb-2 text-right font-normal">Mcap</th>
                  <th className="pb-2 text-right font-normal">Vol 24h</th>
                  <th className="pb-2 text-right font-normal">From ATH</th>
                  <th className="pb-2 pl-3 text-left font-normal">7d</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pot-border">
                {data.legs.map((l, i) => {
                  const m = l.market
                  return (
                    <tr key={l.mint}>
                      <td className="py-2.5">
                        <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: legColor(i) }} />
                        {l.coingeckoId ? (
                          <a href={coingeckoUrl(l.coingeckoId)} target="_blank" rel="noopener noreferrer" className="font-mono text-white underline-offset-2 hover:underline">{l.symbol}</a>
                        ) : (
                          <span className="font-mono text-white">{l.symbol}</span>
                        )}
                        {m?.marketCapRank ? <span className="ml-1.5 font-mono text-[10px] text-pot-muted">#{m.marketCapRank}</span> : null}
                      </td>
                      <td className="text-right font-mono tabular-nums text-white">{m ? fmtPrice(m.priceUsd) : '—'}</td>
                      <td className={`text-right font-mono tabular-nums ${tone(m?.change24hPct)}`}>{pct(m?.change24hPct, 1)}</td>
                      <td className={`text-right font-mono tabular-nums ${tone(m?.change7dPct)}`}>{pct(m?.change7dPct, 1)}</td>
                      <td className={`text-right font-mono tabular-nums ${tone(m?.change30dPct)}`}>{pct(m?.change30dPct, 1)}</td>
                      <td className={`text-right font-mono tabular-nums ${tone(m?.change1yPct)}`}>{pct(m?.change1yPct, 0)}</td>
                      <td className="text-right font-mono tabular-nums text-pot-muted" title={m?.fdvUsd ? `FDV ${usdCompact(m.fdvUsd)}` : undefined}>{m ? usdCompact(m.marketCapUsd) : '—'}</td>
                      <td className="text-right font-mono tabular-nums text-pot-muted">{m ? usdCompact(m.volume24hUsd) : '—'}</td>
                      <td className="text-right font-mono tabular-nums text-pot-muted">{pct(m?.athChangePct, 0)}</td>
                      <td className="pl-3"><Spark values={m?.sparkline7d ?? []} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {data.legs.some((l) => l.idSource === 'symbol-map') && (
              <p className="mt-3 text-xs text-pot-muted">Devnet: the Pot holds test tokens priced by Pyth. Market data shown is for the real asset each one tracks.</p>
            )}
          </div>
        )}
        <div className="mt-3"><CoinGeckoCredit observedAt={data?.observedAt} /></div>
      </Card>

      {/* Wallet position */}
      <Card title="My position" right={<span className="font-mono text-xs uppercase tracking-[0.12em] text-pot-muted">from your on-chain history</span>}>
        {!pubkey && <p className="mt-4 text-sm text-pot-muted">Connect a wallet to see what you put in, what it is worth now and your P&amp;L.</p>}
        {pubkey && ledger.isLoading && <p className="mt-4 text-sm text-pot-muted">Reading your deposits and exits…</p>}
        {pubkey && ledger.data && ledger.data.length === 0 && <p className="mt-4 text-sm text-pot-muted">No deposits from this wallet yet.</p>}
        {position && (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Kpi label="Put in, USDC" value={usd(position.depositedUsd)} sub={`entry fees ${usd(position.entryFeesUsd)}`} />
              <Kpi label="Worth now" value={usd(position.valueUsd)} sub={`${position.sharesNow.toLocaleString(undefined, { maximumFractionDigits: 4 })} $${pot.symbol}`} />
              <Kpi label="Unrealized P&L" value={usd(position.unrealizedUsd, true)} cls={tone(position.unrealizedUsd)} sub={pct(position.unrealizedPct)} />
              <Kpi label="Realized P&L" value={usd(position.realizedUsd, true)} cls={tone(position.realizedUsd)} sub={`USDC out ${usd(position.withdrawnUsd)}`} />
              <Kpi label="Total P&L" value={usd(position.totalPnlUsd, true)} cls={tone(position.totalPnlUsd)} />
              <Kpi label="Avg entry / now" value={position.avgEntryPrice ? `$${position.avgEntryPrice.toFixed(4)}` : '—'} sub={`now $${position.indexPrice.toFixed(4)}`} />
              <Kpi
                label="Same USDC in SOL"
                value={position.solBenchmark ? usd(position.solBenchmark.totalPnlUsd, true) : '—'}
                cls={tone(position.solBenchmark?.totalPnlUsd)}
                sub={position.solBenchmark ? `${position.totalPnlUsd >= position.solBenchmark.totalPnlUsd ? 'Pot ahead by' : 'Pot behind by'} ${usd(Math.abs(position.totalPnlUsd - position.solBenchmark.totalPnlUsd))}` : live ? 'SOL history too short' : 'needs CoinGecko history'}
              />
              <Kpi label="Redeem now costs" value={usd(position.exitFeeNowUsd)} sub={`0.50% stays in the Pot · +${usd(position.conversionFeeNowUsd)} max if to USDC`} />
            </div>

            <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.12em] text-pot-muted">What you own through the Pot</p>
            <ul className="mt-2 divide-y divide-pot-border text-sm">
              {position.lookThrough.map((r) => {
                const i = legIndex(r.mint)
                return (
                  <li key={r.mint} className="grid grid-cols-[1fr_1fr_.9fr_.9fr] items-center gap-3 py-2">
                    <span className="font-mono text-white"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: legColor(i >= 0 ? i : 0) }} />{r.symbol}</span>
                    <span className="text-right font-mono tabular-nums text-pot-muted">{r.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}</span>
                    <span className="text-right font-mono tabular-nums text-white">{usd(r.valueUsd)}</span>
                    <span className={`text-right font-mono tabular-nums ${tone(r.pnlUsd)}`} title="Since your entries, on the shares you still hold">{usd(r.pnlUsd, true)}</span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 text-xs text-pot-muted">
              Amounts and fees come from your deposit and exit events on Solana; values use the Pot&apos;s Pyth prices. Cost is average cost. Exits paid in assets end that part of the position without realizing P&amp;L{position.inKindExits ? ` (${position.inKindExits} such exit${position.inKindExits > 1 ? 's' : ''})` : ''}. Per-asset P&amp;L and the SOL comparison use CoinGecko history and today&apos;s basket, so treat them as estimates.
            </p>
            <div className="mt-2"><CoinGeckoCredit observedAt={data?.observedAt} /></div>
          </>
        )}
      </Card>
    </div>
  )
}
