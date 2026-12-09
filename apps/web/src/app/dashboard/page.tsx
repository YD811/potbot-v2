'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import toast from 'react-hot-toast'
import { useQuery } from '@tanstack/react-query'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { PageHeader } from '@/components/PageHeader'
import { BagDashboard } from '@/components/bag/BagDashboard'
import { useBagWallet } from '@/hooks/useBagWallet'

import { ConnectButton } from '@/components/ConnectButton'
import { usePotIndexProgram, usePots, useAllPotStats, useNavHistoryAll } from '@/hooks/usePotIndex'
import { Sparkline } from '@/components/pot-index/NavChart'
import { fetchPotActivity, fetchWalletPosition, type PotEvent, type PotView } from '@/lib/pot-index/client'
import { plantSrc, potSeries, stageForUsd, STAGES } from '@/lib/pot-index/garden'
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

  const fmtShares = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 4 })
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

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <PageHeader
        eyebrow="Dashboard"
        title="Your dashboard"
        lede="Everything your wallet holds in PotBot: what it is worth, how it moved, what you own underneath, and what you earned."
      />

      {!bagWallet && !pubkey && (
        <div className="card mx-auto max-w-md p-7 text-center">
          <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white">Your PotBot in one view</h2>
          <ul className="mx-auto mt-4 max-w-xs space-y-2 text-left text-sm text-pot-muted">
            {['What your POTfolios and BAG are worth, and your profit or loss', 'What you own underneath, crypto and stocks', 'What you earned as a creator and through your links'].map((t) => (
              <li key={t} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-pot-accent" />{t}</li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap justify-center gap-3 [&>button]:!justify-center">
            <ConnectButton />
            <Link href="/portfolios" className="btn-secondary">See POTfolios</Link>
          </div>
        </div>
      )}


      {pubkey && (
        <>
          <nav aria-label="Dashboard sections" className="mb-5 flex flex-wrap gap-1.5 text-sm">
            {[['#overview', 'Overview'], ['#holdings', 'POTfolios'], ['#exposure', 'What you own'], ['#earn', 'Earn'], ['#activity', 'Activity'], ...(bagWallet ? [['#bag', 'BAG']] : [])].map(([h, l]) => (
              <a key={h} href={h} className="rounded-full border border-pot-border px-3 py-1 text-pot-ink transition hover:border-pot-accent/60">{l}</a>
            ))}
          </nav>
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.12em] text-pot-muted">POTfolios · devnet preview, test funds only</p>
          <div id="overview" className="mb-6 grid scroll-mt-24 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Value" value={usd(total)} hint={`${rows.length} POTfolio${rows.length === 1 ? '' : 's'} held`} />
            <Tile label="7 days" value={change7d === null ? '-' : `${change7d >= 0 ? '+' : ''}${(change7d * 100).toFixed(2)}%`} tone={change7d === null ? undefined : tone(change7d)} hint="index prices, weighted by what you hold" />
            <Tile label="Profit / loss" value={`${sign(totalPnl)}${usd(Math.abs(totalPnl))}`} tone={tone(totalPnl)} hint={`open; realized ${sign(totalRealized)}${usd(Math.abs(totalRealized))}`} />
            <Tile label="Earned as creator" value={usd(creatorFees)} tone={creatorFees > 0 ? 'text-pot-green' : undefined} hint={`${createdCount} created · ${CREATOR_SHARE * 100}% of the ${ENTRY_FEE_BPS / 100}% entry fee`} />
          </div>

          <section id="holdings" className="mb-6 scroll-mt-24 rounded-3xl border border-pot-border bg-pot-card p-6">
            <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">Your POTfolios</h2>
            {data.isLoading && <p className="mt-3 text-[15px] text-pot-muted">Reading your wallet.</p>}
            {data.data && rows.length === 0 && (
              <div className="mt-4 rounded-2xl border border-pot-border p-6 text-center">
                <p className="text-[15px] text-pot-muted">Nothing here yet.</p>
                <div className="mt-4 flex flex-wrap justify-center gap-3">
                  <Link href="/portfolios" className="btn-primary">Explore POTfolios</Link>
                  <Link href="/portfolios/new" className="btn-secondary">Build your own</Link>
                </div>
              </div>
            )}
            {rows.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-[15px]">
                  <thead>
                    <tr className="text-left font-mono text-xs uppercase tracking-[0.14em] text-pot-muted">
                      <th className="py-2 pr-4 font-normal">POTfolio</th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Tokens</th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Share</th>
                      <th className="hidden py-2 pr-4 font-normal md:table-cell">7d</th>
                      <th className="py-2 pr-4 text-right font-normal">Value</th>
                      <th className="py-2 text-right font-normal">P&L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pot-border">
                    {rows.map((r) => {
                      const lvl = stageForUsd(r.nav)
                      const href = `/portfolios/${r.pot.indexMint.toBase58()}`
                      return (
                        <tr key={r.pot.address.toBase58()} className="transition hover:bg-pot-dark/60">
                          <td className="py-3 pr-4">
                            <Link href={href} className="flex items-center gap-3">
                              <img src={plantSrc(potSeries(r.pot), lvl)} alt="" className="h-10 w-10 shrink-0 rounded-xl object-contain" />
                              <span className="min-w-0">
                                <span className="block truncate font-semibold text-white">{r.pot.name} <span className="font-mono text-sm text-pot-muted">${r.pot.symbol}</span></span>
                                <span className="block text-xs text-pot-muted">
                                  avg entry <span className="font-mono tabular-nums">{r.shares > 0 && r.costUsd > 0 ? usd(r.costUsd / r.shares, 4) : '-'}</span>, Level {lvl} {STAGES[lvl - 1].name}
                                </span>
                              </span>
                            </Link>
                          </td>
                          <td className="hidden py-3 pr-4 text-right font-mono tabular-nums text-white sm:table-cell">{fmtShares(r.shares)}</td>
                          <td className="hidden py-3 pr-4 text-right font-mono tabular-nums text-white sm:table-cell">{r.share.toFixed(2)}%</td>
                          <td className="hidden w-28 py-3 pr-4 md:table-cell">
                            <Sparkline points={series.data?.[r.pot.indexMint.toBase58()] ?? []} width={112} height={32} fill={false} className="h-8 w-28" />
                          </td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums text-white">
                            {usd(r.value)}
                            <span className="block text-xs text-pot-muted">of {usd(r.nav, 0)}</span>
                          </td>
                          <td className={`py-3 text-right font-mono tabular-nums ${tone(r.pnl)}`}>
                            {r.costUsd > 0 ? (
                              <>
                                {sign(r.pnl)}{usd(Math.abs(r.pnl))}
                                <span className="block text-xs">{r.pnl >= 0 ? '+' : ''}{r.pct.toFixed(2)}%</span>
                              </>
                            ) : (
                              <span className="text-pot-muted">-</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {exposure.list.length > 0 && (
            <section id="exposure" className="mb-6 scroll-mt-24 rounded-3xl border border-pot-border bg-pot-card p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">What you own underneath</h2>
                <span className="text-sm text-pot-muted">Stocks and gold {(exposure.stockShare * 100).toFixed(0)}% · crypto {((1 - exposure.stockShare) * 100).toFixed(0)}%</span>
              </div>
              <p className="mt-1 text-sm text-pot-muted">Your positions split by each POTfolio&apos;s target weights, added up across POTfolios.</p>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full" role="img" aria-label={exposure.list.map((x) => `${x.symbol} ${((x.usd / exposure.sum) * 100).toFixed(1)}%`).join(', ')}>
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
            </section>
          )}

          <section id="earn" className="mb-6 scroll-mt-24 rounded-3xl border border-pot-border bg-pot-card p-6">
            <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">Invite and earn</h2>
            <p className="mt-2 text-[15px] text-pot-muted">Deposits made through your link pay you <span className="font-mono tabular-nums text-white">{CREATOR_SHARE * 100}%</span> of the <span className="font-mono tabular-nums text-white">{ENTRY_FEE_BPS / 100}%</span> entry fee, on-chain, in the same transaction. One link per POTfolio.</p>
            <div className="mt-4 space-y-2">
              {(rows.length ? rows.map((r) => r.pot) : (pots.data ?? []).slice(0, 3)).map((p) => {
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
          </section>

          {data.data && data.data.created.length > 0 && (
            <section className="mb-6 rounded-3xl border border-pot-border bg-pot-card p-6">
              <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">POTfolios you created</h2>
              <div className="mt-3 divide-y divide-pot-border">
                {data.data.created.map((c) => {
                  const st = stats.data?.[c.pot.address.toBase58()]
                  return (
                    <Link key={c.pot.address.toBase58()} href={`/portfolios/${c.pot.indexMint.toBase58()}`} className="flex items-center gap-3 py-3 transition hover:bg-pot-dark/60">
                      <img src={plantSrc(potSeries(c.pot), stageForUsd(st?.navUsd ?? 0))} alt="" className="h-9 w-9 rounded-xl object-contain" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-white">{c.pot.name} <span className="font-mono text-sm text-pot-muted">${c.pot.symbol}</span></div>
                        <div className="text-xs text-pot-muted">
                          TVL <span className="font-mono tabular-nums">{usd(st?.navUsd ?? 0, 0)}</span>, <span className="font-mono tabular-nums">{st?.holders ?? 0}</span> holders, <span className="font-mono tabular-nums">{c.deposits}</span> deposits
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono text-xs uppercase tracking-[0.14em] text-pot-muted">fees earned</div>
                        <div className="font-mono font-semibold tabular-nums text-pot-green">{usd(c.feesUsd)}</div>
                      </div>
                    </Link>
                  )
                })}
              </div>
            </section>
          )}

          {data.data && data.data.activity.length > 0 && (
            <section id="activity" className="scroll-mt-24 rounded-3xl border border-pot-border bg-pot-card p-6">
              <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">Your activity</h2>
              <ul className="mt-3 divide-y divide-pot-border text-[15px]">
                {data.data.activity.map((e) => (
                  <li key={e.sig} className="flex items-center justify-between gap-3 py-3">
                    <span className="text-white">
                      {e.kind === 'deposit'
                        ? <>Deposited <span className="font-mono tabular-nums">{usd(e.amountUsdc)}</span> for <span className="font-mono tabular-nums">{fmtShares(e.shares)} ${e.pot.symbol}</span></>
                        : <>Redeemed <span className="font-mono tabular-nums">{fmtShares(e.shares)} ${e.pot.symbol}</span>{e.toUsdc ? <> for <span className="font-mono tabular-nums">{usd(e.usdcOut)}</span></> : ' for the assets'}</>}
                    </span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-pot-muted">
                      {e.time ? new Date(e.time * 1000).toLocaleString() : ''}{' '}
                      <a className="ml-1 text-white underline underline-offset-4" href={explorerTx(e.sig)} target="_blank" rel="noreferrer">tx</a>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {bagWallet && (
        <section id="bag" className="mt-10 scroll-mt-24">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.12em] text-pot-muted">BAG · mainnet</p>
          <BagDashboard />
        </section>
      )}
    </div>
  )
}

function Tile({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="v3-rise rounded-3xl border border-pot-border bg-pot-card p-5">
      <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-pot-muted">{label}</div>
      <div className={`mt-1.5 font-display text-3xl font-semibold tabular-nums tracking-[-0.02em] ${tone ?? 'text-white'}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-pot-muted">{hint}</div>}
    </div>
  )
}
