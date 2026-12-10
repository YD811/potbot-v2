'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useQuery } from '@tanstack/react-query'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { PageHeader } from '@/components/PageHeader'
import { BagDashboard } from '@/components/bag/BagDashboard'
import { useBagWallet } from '@/hooks/useBagWallet'

import { ConnectButton } from '@/components/ConnectButton'
import { usePotIndexProgram, usePotIndexActions, usePots, useAllPotStats, useNavHistoryAll, type NavPoint } from '@/hooks/usePotIndex'
import { PlantBadge } from '@/components/pot-index/PlantBadge'
import { PotWeatherBadge } from '@/components/pot-index/PotWeather'
import { Sparkline } from '@/components/pot-index/NavChart'
import { fetchPotActivity, fetchWalletPosition, type PotEvent, type PotView } from '@/lib/pot-index/client'
import { stageForUsd, STAGES } from '@/lib/pot-index/garden'
import { ENTRY_FEE_BPS } from '@/lib/pot-index/client'
import { assetByMint, explorerTx } from '@/lib/pot-index/registry'
import { isStockAsset } from '@/lib/pot-index/garden'
import { legColor } from '@/components/pot-index/CompositionBar'

const usd = (v: number, d = 2) => `$${v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`
const CREATOR_SHARE = 0.4 // of the entry fee

/**
 * My Dashboard: only what belongs to the connected wallet. Positions with the share of each
 * POTfolio, the POTfolios this wallet created with the fees they earned, and the wallet's own
 * activity. Everything is read from the chain (token accounts + transaction history).
 */
export default function DashboardPage() {
  const { connection, pubkey } = usePotIndexProgram()
  const { address: bagWallet } = useBagWallet()
  const pots = usePots()
  const stats = useAllPotStats(pots.data)
  const series = useNavHistoryAll()
  const me = pubkey?.toBase58()

  const data = useQuery({
    queryKey: ['pot-index', 'dashboard', me, (pots.data ?? []).map((p) => p.address.toBase58()).join(',')],
    enabled: !!pubkey && !!pots.data && pots.data.length > 0,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const list = pots.data!
      const atas = list.map((p) => getAssociatedTokenAddressSync(p.indexMint, pubkey!))
      const infos = await connection.getMultipleAccountsInfo(atas, 'confirmed')
      const positions: { pot: PotView; shares: number; costUsd: number; realizedUsd: number; depositedUsd: number; withdrawnUsd: number }[] = []
      for (let i = 0; i < list.length; i++) {
        if (!infos[i]) continue
        const bal = await connection.getTokenAccountBalance(atas[i], 'confirmed').catch(() => null)
        const shares = Number(bal?.value.uiAmount ?? 0)
        const pos = await fetchWalletPosition(connection, list[i], pubkey!).catch(() => null)
        if (shares <= 0 && !(pos && pos.events > 0)) continue
        positions.push({ pot: list[i], shares, costUsd: pos?.costUsd ?? 0, realizedUsd: pos?.realizedUsd ?? 0, depositedUsd: pos?.depositedUsd ?? 0, withdrawnUsd: pos?.withdrawnUsd ?? 0 })
      }
      // POTfolios this wallet created: entry fees earned (40% of each deposit's fee), from the Pot's history.
      const mine = list.filter((p) => p.creator.equals(pubkey!))
      const created: { pot: PotView; deposits: number; feesUsd: number; events: PotEvent[] }[] = []
      for (const p of mine) {
        const ev = await fetchPotActivity(connection, p, 100).catch(() => [] as PotEvent[])
        const deps = ev.filter((e): e is Extract<PotEvent, { kind: 'deposit' }> => e.kind === 'deposit')
        created.push({ pot: p, deposits: deps.length, feesUsd: deps.reduce((s, e) => s + e.feeUsdc * CREATOR_SHARE, 0), events: ev })
      }
      // The wallet's own activity across the POTfolios it touched.
      type Mine = (Extract<PotEvent, { kind: 'deposit' }> | Extract<PotEvent, { kind: 'exit' }>) & { pot: PotView }
      const activity: Mine[] = []
      for (const h of positions) {
        const ev = await fetchPotActivity(connection, h.pot, 60).catch(() => [] as PotEvent[])
        for (const e of ev) if ((e.kind === 'deposit' || e.kind === 'exit') && e.user === me) activity.push({ ...e, pot: h.pot } as Mine)
      }
      activity.sort((a, b) => (b.time ?? 0) - (a.time ?? 0))
      return { positions, created, activity: activity.slice(0, 20) }
    },
  })


  const rows = useMemo(
    () =>
      (data.data?.positions ?? []).map((h) => {
        const st = stats.data?.[h.pot.address.toBase58()]
        const value = h.shares * (st?.indexPrice ?? 1)
        const pnl = h.costUsd > 0 ? value - h.costUsd : 0
        const share = st && st.supply > 0 ? (h.shares / st.supply) * 100 : 0
        return { ...h, value, pnl, pct: h.costUsd > 0 ? (pnl / h.costUsd) * 100 : 0, share, nav: st?.navUsd ?? 0 }
      }),
    [data.data, stats.data],
  )
  const total = rows.reduce((a, r) => a + r.value, 0)
  const totalPnl = rows.reduce((a, r) => a + r.pnl, 0)
  const totalRealized = rows.reduce((a, r) => a + r.realizedUsd, 0)
  const creatorFees = (data.data?.created ?? []).reduce((a, c) => a + c.feesUsd, 0)
  const tone = (v: number) => (v >= 0 ? 'text-pot-green' : 'text-pot-accent')
  const sign = (v: number) => (v >= 0 ? '+' : '-')

  const createdCount = data.data?.created.length ?? 0

  // 7-day change of the whole position: each POTfolio's index price change, weighted by what you hold in it.
  const change7d = useMemo(() => {
    let w = 0
    let acc = 0
    for (const r of rows) {
      const pts = series.data?.[r.pot.indexMint.toBase58()] ?? []
      if (pts.length < 2 || pts[0].price <= 0 || r.value <= 0) continue
      acc += r.value * (pts[pts.length - 1].price / pts[0].price - 1)
      w += r.value
    }
    return w > 0 ? acc / w : null
  }, [rows, series.data])

  // What the wallet owns underneath: value of each position split by the POTfolio's target weights.
  const exposure = useMemo(() => {
    const by: Record<string, { symbol: string; usd: number; stock: boolean }> = {}
    for (const r of rows) {
      for (const l of r.pot.legs) {
        const a = assetByMint(l.mint.toBase58())
        const k = a?.symbol ?? l.mint.toBase58().slice(0, 4)
        by[k] = by[k] ?? { symbol: k.replace(/X$/, 'x'), usd: 0, stock: isStockAsset(a) }
        by[k].usd += r.value * (l.weightBps / 10_000)
      }
    }
    const list = Object.values(by).filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd)
    const sum = list.reduce((a, x) => a + x.usd, 0)
    const stocks = list.filter((x) => x.stock).reduce((a, x) => a + x.usd, 0)
    return { list, sum, stockShare: sum > 0 ? stocks / sum : 0 }
  }, [rows])

  const [tab, setTab] = useState<'potfolios' | 'bag'>('potfolios')
  const [more, setMore] = useState<'own' | 'activity' | 'earn'>('own')
  const showBagTab = !!bagWallet
  const view = !pubkey && bagWallet ? 'bag' : tab

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <PageHeader eyebrow="Dashboard" title="Your dashboard" lede="What you hold, how it moved, and one tap to add more." />

      {!bagWallet && !pubkey && (
        <div className="card mx-auto max-w-md p-7 text-center">
          <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white">Connect to see your POTfolios</h2>
          <p className="mt-3 text-sm text-pot-muted">Your POTfolios, what they are worth, and a Water button to top them up.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3 [&>button]:!justify-center">
            <ConnectButton />
            <Link href="/portfolios" className="btn-secondary">See POTfolios</Link>
          </div>
        </div>
      )}

      {(pubkey || bagWallet) && showBagTab && (
        <div role="tablist" aria-label="Product" className="mb-6 inline-flex rounded-full border border-pot-border bg-pot-card p-1 text-sm">
          {([['potfolios', 'POTfolios · devnet'], ['bag', 'BAG · mainnet']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={view === id} type="button" onClick={() => setTab(id)} className={`rounded-full px-4 py-1.5 transition ${view === id ? 'bg-pot-accent font-semibold text-pot-dark' : 'text-pot-muted hover:text-pot-ink'}`}>
              {label}
            </button>
          ))}
        </div>
      )}

      {view === 'potfolios' && pubkey && (
        <>
          {!showBagTab && <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.12em] text-pot-muted">POTfolios · devnet preview, test funds only</p>}
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <Tile label="Value" value={usd(total)} hint={`${rows.length} POTfolio${rows.length === 1 ? '' : 's'}`} />
            <Tile label="Profit / loss" value={`${sign(totalPnl)}${usd(Math.abs(totalPnl))}`} tone={tone(totalPnl)} hint={totalRealized !== 0 ? `already taken ${sign(totalRealized)}${usd(Math.abs(totalRealized))}` : 'on what you hold now'} />
            <Tile label="7 days" value={change7d === null ? '-' : `${change7d >= 0 ? '+' : ''}${(change7d * 100).toFixed(2)}%`} tone={change7d === null ? undefined : tone(change7d)} hint="weighted by what you hold" />
          </div>

          <section aria-labelledby="my-pots" className="mb-6">
            <h2 id="my-pots" className="mb-3 font-display text-2xl font-semibold tracking-[-0.02em] text-white">Your POTfolios</h2>
            {data.isLoading && <p className="text-[15px] text-pot-muted">Reading your wallet.</p>}
            {data.data && rows.length === 0 && (
              <div className="rounded-3xl border border-pot-border bg-pot-card p-6 text-center">
                <p className="text-[15px] text-pot-muted">You hold no POTfolio yet. Pick one, put in a few test USDC, and it shows up here.</p>
                <div className="mt-4 flex flex-wrap justify-center gap-3">
                  <Link href="/portfolios" className="btn-primary">Pick a POTfolio</Link>
                  <Link href="/portfolios/new" className="btn-secondary">Build your own</Link>
                </div>
              </div>
            )}
            <div className="space-y-3">
              {rows.map((r) => (
                <PotRow
                  key={r.pot.address.toBase58()}
                  pot={r.pot}
                  shares={r.shares}
                  value={r.value}
                  pnl={r.pnl}
                  pct={r.pct}
                  hasCost={r.costUsd > 0}
                  nav={r.nav}
                  points={series.data?.[r.pot.indexMint.toBase58()] ?? []}
                  onWatered={() => void data.refetch()}
                />
              ))}
            </div>
          </section>

          {rows.length > 0 && (
            <section className="rounded-3xl border border-pot-border bg-pot-card p-6">
              <div role="tablist" aria-label="More" className="flex flex-wrap gap-1.5 text-sm">
                {([['own', 'What you own'], ['activity', 'Activity'], ['earn', createdCount ? 'Earn and created' : 'Invite and earn']] as const).map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={more === id} type="button" onClick={() => setMore(id)} className={`rounded-full border px-3 py-1 transition ${more === id ? 'border-pot-accent text-white' : 'border-pot-border text-pot-muted hover:text-pot-ink'}`}>
                    {label}
                  </button>
                ))}
              </div>

              {more === 'own' && exposure.list.length > 0 && (
                <div className="mt-5">
                  <p className="text-sm text-pot-muted">You hold one token per POTfolio. Underneath, the POTfolio holds these assets for you. Stocks and gold {(exposure.stockShare * 100).toFixed(0)}%, crypto {((1 - exposure.stockShare) * 100).toFixed(0)}%.</p>
                  <div className="mt-3 flex h-3 overflow-hidden rounded-full" role="img" aria-label={exposure.list.map((x) => `${x.symbol} ${((x.usd / exposure.sum) * 100).toFixed(1)}%`).join(', ')}>
                    {exposure.list.map((x, i) => <span key={x.symbol} style={{ width: `${(x.usd / exposure.sum) * 100}%`, background: legColor(i) }} />)}
                  </div>
                  <ul className="mt-4 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {exposure.list.slice(0, 12).map((x, i) => (
                      <li key={x.symbol} className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: legColor(i) }} />
                        <span className="font-mono text-white">{x.symbol}</span>
                        {x.stock ? <span className="rounded-full border border-pot-border px-1.5 text-xs text-pot-muted">stock</span> : null}
                        <span className="ml-auto font-mono tabular-nums text-pot-muted">{usd(x.usd)} · {((x.usd / exposure.sum) * 100).toFixed(1)}%</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {more === 'activity' && (
                <ul className="mt-4 divide-y divide-pot-border text-[15px]">
                  {(data.data?.activity ?? []).length === 0 && <li className="py-3 text-pot-muted">No deposits or redemptions yet.</li>}
                  {(data.data?.activity ?? []).slice(0, 10).map((e) => (
                    <li key={e.sig} className="flex items-center justify-between gap-3 py-3">
                      <span className="text-white">
                        {e.kind === 'deposit'
                          ? <>Added <span className="font-mono tabular-nums">{usd(e.amountUsdc)}</span> to ${e.pot.symbol}</>
                          : <>Redeemed <span className="font-mono tabular-nums">{fmtShares(e.shares)} ${e.pot.symbol}</span>{e.toUsdc ? <> for <span className="font-mono tabular-nums">{usd(e.usdcOut)}</span></> : ' for the assets'}</>}
                      </span>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-pot-muted">
                        {e.time ? new Date(e.time * 1000).toLocaleDateString() : ''}{' '}
                        <a className="ml-1 text-white underline underline-offset-4" href={explorerTx(e.sig)} target="_blank" rel="noreferrer">tx</a>
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {more === 'earn' && (
                <div className="mt-4">
                  <p className="text-sm text-pot-muted">Deposits through your link pay you {CREATOR_SHARE * 100}% of the {ENTRY_FEE_BPS / 100}% entry fee, on-chain, in the same transaction.{createdCount ? ` Earned as creator so far: ${usd(creatorFees)}.` : ''}</p>
                  <div className="mt-3 space-y-2">
                    {rows.map((r) => r.pot).map((p) => {
                      const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://potbot.fun'}/portfolios/${p.indexMint.toBase58()}?ref=${me}`
                      return (
                        <div key={p.address.toBase58()} className="flex items-center gap-2">
                          <span className="w-24 shrink-0 truncate font-mono text-sm text-white">${p.symbol}</span>
                          <input readOnly value={link} className="input flex-1 truncate font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                          <button type="button" className="btn-secondary shrink-0" onClick={() => { void navigator.clipboard.writeText(link); toast.success(`Link for $${p.symbol} copied`) }}>Copy</button>
                        </div>
                      )
                    })}
                  </div>
                  {(data.data?.created ?? []).length > 0 && (
                    <ul className="mt-4 divide-y divide-pot-border text-sm">
                      {data.data!.created.map((c) => (
                        <li key={c.pot.address.toBase58()} className="flex items-center justify-between py-2">
                          <Link href={`/portfolios/${c.pot.indexMint.toBase58()}`} className="text-white underline-offset-4 hover:underline">You created {c.pot.name}</Link>
                          <span className="font-mono tabular-nums text-pot-muted">{c.deposits} deposits · <span className="text-pot-green">{usd(c.feesUsd)}</span></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {view === 'bag' && bagWallet && (
        <section id="bag" className="scroll-mt-24">
          <BagDashboard />
        </section>
      )}
    </div>
  )
}

const WATER_AMOUNTS = [5, 10, 25]

/** One POTfolio you hold: plant, weather, value, and the two ways to add more (Water now, Auto-water). */
function PotRow({ pot, shares, value, pnl, pct, hasCost, nav, points, onWatered }: {
  pot: PotView; shares: number; value: number; pnl: number; pct: number; hasCost: boolean; nav: number
  points: NavPoint[]; onWatered: () => void
}) {
  const { deposit } = usePotIndexActions()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState(10)
  const [busy, setBusy] = useState(false)
  const mint = pot.indexMint.toBase58()
  const lvl = stageForUsd(nav)
  const water = async () => {
    setBusy(true)
    try {
      const sigs = await deposit(pot, amount, null)
      toast.success(`Watered $${pot.symbol} with ${usd(amount, 0)}. You got more $${pot.symbol}; the POTfolio buys the assets inside.`)
      if (sigs[0]) window.open(explorerTx(sigs[0]), '_blank', 'noopener')
      setOpen(false)
      onWatered()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="rounded-3xl border border-pot-border bg-pot-card p-5">
      <div className="flex flex-wrap items-center gap-4">
        <Link href={`/portfolios/${mint}`} className="flex min-w-0 flex-1 items-center gap-3">
          <PlantBadge pot={pot} navUsd={nav} size={52} />
          <span className="min-w-0">
            <span className="block truncate font-semibold text-white">{pot.name} <span className="font-mono text-sm text-pot-muted">${pot.symbol}</span></span>
            <span className="block text-xs text-pot-muted">{fmtShares(shares)} ${pot.symbol} · Level {lvl} {STAGES[lvl - 1].name}</span>
          </span>
        </Link>
        <Sparkline points={points} width={112} height={32} fill={false} className="hidden h-8 w-28 md:block" />
        <div className="text-right">
          <div className="font-mono font-semibold tabular-nums text-white">{usd(value)}</div>
          <div className={`font-mono text-xs tabular-nums ${hasCost ? (pnl >= 0 ? 'text-pot-green' : 'text-pot-accent') : 'text-pot-muted'}`}>
            {hasCost ? `${pnl >= 0 ? '+' : '-'}${usd(Math.abs(pnl))} (${pnl >= 0 ? '+' : ''}${pct.toFixed(1)}%)` : '-'}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <PotWeatherBadge mint={mint} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>Water</button>
          <Link href={`/autopilot?pot=${mint}`} className="btn-secondary" title="Let an agent water this POTfolio on your schedule, within limits you set">Auto-water</Link>
        </div>
      </div>
      {open && (
        <div className="mt-4 rounded-2xl border border-pot-border bg-pot-dark/40 p-4">
          <p className="text-sm text-pot-muted">Add a little test USDC. You get more ${pot.symbol}; the POTfolio buys its assets for you and keeps them inside.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {WATER_AMOUNTS.map((a) => (
              <button key={a} type="button" onClick={() => setAmount(a)} aria-pressed={amount === a} className={`rounded-full border px-3 py-1.5 text-sm tabular-nums ${amount === a ? 'border-pot-accent text-white' : 'border-pot-border text-pot-muted'}`}>
                ${a}
              </button>
            ))}
            <button type="button" className="btn-primary ml-auto" disabled={busy} onClick={water}>{busy ? 'Watering' : `Water ${usd(amount, 0)}`}</button>
          </div>
        </div>
      )}
    </article>
  )
}

const fmtShares = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 4 })

function Tile({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="v3-rise rounded-3xl border border-pot-border bg-pot-card p-5">
      <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-pot-muted">{label}</div>
      <div className={`mt-1.5 font-display text-3xl font-semibold tabular-nums tracking-[-0.02em] ${tone ?? 'text-white'}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-pot-muted">{hint}</div>}
    </div>
  )
}
