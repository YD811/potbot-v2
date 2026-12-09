'use client'

import { useMemo, useState } from 'react'
import { ATTRIBUTION, RULES, STAGES, type Condition } from '@/lib/garden/config'
import type { GardenPot, GardenSnapshot } from '@/lib/garden/types'
import { usdCompact, utc } from '@/components/long-tail/format'
import { Plant } from './Plant'

const CONDITION_COPY: Record<Condition, { label: string; cls: string; rule: string }> = {
  rising: { label: 'Rising fast', cls: 'border-pot-green/60 text-pot-green', rule: `market cap +${RULES.risingAt7d * 100}% or more in 7 days` },
  healthy: { label: 'Healthy', cls: 'border-pot-border text-pot-muted', rule: 'anything in between' },
  frozen: { label: 'Frozen', cls: 'border-sky-400/60 text-sky-500', rule: `market cap moved less than ±${RULES.frozenBand14d * 100}% in 14 days: it stopped growing` },
  wilting: { label: 'Wilting', cls: 'border-pot-accent/70 text-pot-accent', rule: `market cap ${RULES.wiltingAt7d * 100}% or worse in 7 days` },
}

const signed = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

export function Badge({ condition }: { condition: Condition }) {
  const c = CONDITION_COPY[condition]
  return <span className={`rounded-full border px-2 py-0.5 text-xs ${c.cls}`}>{c.label}</span>
}

function Spark({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(' ')
  return (
    <svg viewBox="0 0 100 30" className="h-8 w-full" preserveAspectRatio="none" aria-label="Pot market cap, last 7 days">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function PotCard({ pot, active, onSelect }: { pot: GardenPot; active: boolean; onSelect: () => void }) {
  const nodata = pot.status === 'nodata'
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={`flex flex-col items-center rounded-2xl border bg-pot-card p-3 text-left transition hover:border-pot-accent/60 ${active ? 'border-pot-accent' : 'border-pot-border'}`}
    >
      <div className="flex h-[200px] w-full items-end justify-center sm:h-[276px]">
        {nodata ? (
          <Plant stage={1} condition="healthy" label={pot.label} color={pot.color} alt={`${pot.name}: not enough data`} src="/garden-v1/state-nodata.webp" />
        ) : (
          <Plant stage={pot.stage} condition={pot.condition} label={pot.label} color={pot.color} alt={`${pot.name}: ${pot.stageName}, ${CONDITION_COPY[pot.condition].label}`} scaleByStage />
        )}
      </div>
      <div className="mt-2 w-full">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-pot-ink">{pot.name}</span>
          {nodata ? <span className="text-xs text-pot-muted">no data</span> : <Badge condition={pot.condition} />}
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-pot-muted">
          <span>{nodata ? `${pot.members.length} of ${RULES.minMembers} tokens needed` : `Size ${pot.stage}/6 ${pot.stageName} · ${usdCompact(pot.marketCapUsd)}`}</span>
          {nodata ? null : pot.condition === 'frozen' ? <span>14d {signed(pot.change14d)}</span> : <span>7d {signed(pot.change7d)}</span>}
        </div>
      </div>
    </button>
  )
}

export function PotDetail({ pot, standalone = false }: { pot: GardenPot; standalone?: boolean }) {
  const next = pot.stage < 6 ? STAGES[pot.stage] : null
  return (
    <section className="mt-6 rounded-2xl border border-pot-border bg-pot-card p-5" aria-live="polite">
      <div className="flex flex-col gap-6 md:flex-row">
        <div className="flex justify-center md:w-64">
          <Plant stage={pot.stage} condition={pot.condition} label={pot.label} color={pot.color} alt={pot.name} size="lg" />
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold text-pot-ink">{pot.name} Pot</h2>
            {standalone ? null : <a href={`/garden/${pot.id}`} className="text-sm text-pot-accent underline">Open and share this Pot</a>}
          </div>
          <p className="text-sm text-pot-muted">{pot.blurb} Top {pot.members.length} Solana tokens by market cap{pot.category ? ` from the CoinGecko category “${pot.category}”` : ''}.</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-pot-muted">Market cap</dt><dd className="font-semibold text-pot-ink">{usdCompact(pot.marketCapUsd)}</dd></div>
            <div><dt className="text-pot-muted">7 days</dt><dd className="font-semibold text-pot-ink">{signed(pot.change7d)}</dd></div>
            <div><dt className="text-pot-muted">14 days</dt><dd className="font-semibold text-pot-ink">{signed(pot.change14d)}</dd></div>
            <div><dt className="text-pot-muted">Stage</dt><dd className="font-semibold text-pot-ink">{pot.stage}. {pot.stageName}</dd></div>
          </dl>
          <p className="mt-4 text-sm text-pot-ink"><Badge condition={pot.condition} /> <span className="ml-2">{pot.reason}</span></p>
          {next ? (
            <div className="mt-4">
              <div className="flex justify-between text-xs text-pot-muted"><span>Growth to {next.name}</span><span>{usdCompact(next.minUsd)}</span></div>
              <div className="mt-1 h-2 rounded-full bg-pot-border"><div className="h-2 rounded-full" style={{ width: `${Math.round(pot.progress * 100)}%`, backgroundColor: pot.color }} /></div>
            </div>
          ) : null}
          <div className="mt-4"><div className="text-xs text-pot-muted">Pot market cap, last 7 days (daily)</div><Spark values={pot.daily} color={pot.color} /></div>
        </div>
      </div>
      {pot.members.length ? (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-pot-muted"><th className="py-1 pr-3">Token</th><th className="py-1 pr-3 text-right">Market cap</th><th className="py-1 pr-3 text-right">Weight</th><th className="py-1 pr-3 text-right">7d</th><th className="py-1 text-right">14d</th></tr></thead>
            <tbody>
              {pot.members.map(t => (
                <tr key={t.id} className="border-t border-pot-border">
                  <td className="py-1.5 pr-3">
                    <a href={`https://www.coingecko.com/en/coins/${t.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-pot-ink hover:underline">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {t.image ? <img src={t.image} alt="" className="h-4 w-4 rounded-full" loading="lazy" /> : null}
                      <span className="font-medium">{t.symbol}</span><span className="text-pot-muted">{t.name}</span>
                    </a>
                  </td>
                  <td className="py-1.5 pr-3 text-right">{usdCompact(t.marketCapUsd)}</td>
                  <td className="py-1.5 pr-3 text-right">{((t.marketCapUsd / pot.marketCapUsd) * 100).toFixed(1)}%</td>
                  <td className="py-1.5 pr-3 text-right">{signed(t.change7d)}</td>
                  <td className="py-1.5 text-right">{signed(t.change14d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}

export function Legend() {
  return (
    <section className="mt-10 grid gap-6 md:grid-cols-2">
      <div className="rounded-2xl border border-pot-border bg-pot-card p-5">
        <h3 className="font-semibold text-pot-ink">Size = how big the Pot is</h3>
        <div className="mt-3 flex items-end justify-between gap-1">
          {STAGES.map(s => (
            <div key={s.id} className="flex flex-col items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/garden-v1/stage-${s.id}-healthy.webp`} alt={s.name} className="w-12" loading="lazy" />
              <span className="mt-1 text-[11px] text-pot-ink">{s.name}</span>
              <span className="text-[10px] text-pot-muted">{s.minUsd ? `${usdCompact(s.minUsd)}+` : '<$50M'}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-pot-muted">A Pot moves up only after {RULES.stageConfirmDays} days in a row above the next floor, and down only after {RULES.stageConfirmDays} days {RULES.stageDownBuffer * 100}% below its own floor.</p>
      </div>
      <div className="rounded-2xl border border-pot-border bg-pot-card p-5">
        <h3 className="font-semibold text-pot-ink">Condition = what the market cap did lately</h3>
        <ul className="mt-3 space-y-2 text-sm">
          {(['wilting', 'rising', 'frozen', 'healthy'] as Condition[]).map(c => (
            <li key={c} className="flex items-start gap-2"><Badge condition={c} /><span className="text-pot-muted">{CONDITION_COPY[c].rule}</span></li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-pot-muted">Checked in this order; the first match wins. Changes are weighted by market cap, with no token above {RULES.tokenWeightCap * 100}% of its Pot, and use price change over the window (constant supply).</p>
      </div>
    </section>
  )
}

export function SolanaGarden({ garden, error }: { garden: GardenSnapshot | null; error: string | null }) {
  const pots = useMemo(() => garden?.pots ?? [], [garden])
  const [selected, setSelected] = useState<string | null>(pots.find(p => p.status === 'ok')?.id ?? null)
  const active = pots.find(p => p.id === selected) ?? null

  if (!garden) {
    return <p className="rounded-2xl border border-pot-accent/50 bg-pot-card p-4 text-sm text-pot-ink">{error ?? 'Garden is unavailable right now.'} Try again in a minute.</p>
  }
  const t = garden.treasury
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-pot-muted">
        <span className={`rounded-full border px-2 py-0.5 ${garden.mode === 'live' ? 'border-pot-green/60 text-pot-green' : 'border-pot-amber/60 text-pot-amber'}`}>
          {garden.mode === 'live' ? 'Live CoinGecko data' : 'Recorded CoinGecko snapshot'}
        </span>
        <span>Updated {utc(garden.observedAt)}</span>
      </div>

      {garden.note.length ? (
        <p className="mb-6 rounded-2xl border border-pot-border bg-pot-card p-4 text-sm text-pot-ink"><span className="font-semibold">This week: </span>{garden.note.join(' ')}</p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {pots.map(p => <PotCard key={p.id} pot={p} active={p.id === selected} onSelect={() => setSelected(p.id)} />)}
      </div>

      {active && active.status === 'ok' ? <PotDetail pot={active} /> : null}

      {t ? (
        <section className="mt-6 flex flex-col items-center gap-6 rounded-2xl border border-pot-border bg-pot-card p-5 md:flex-row">
          <Plant stage={t.stage} condition={t.condition} label={t.label} color={t.color} alt="SOL treasuries" src="/garden-v1/pot-treasury.webp" />
          <div className="flex-1 text-sm">
            <div className="flex items-center gap-2"><h2 className="text-lg font-semibold text-pot-ink">{t.name}</h2><Badge condition={t.condition} /></div>
            <p className="text-pot-muted">{t.blurb}</p>
            <p className="mt-2 text-pot-ink">{t.holdingsSol.toLocaleString('en-US', { maximumFractionDigits: 0 })} SOL held by {t.companies} public companies, worth {usdCompact(t.valueUsd)}. {t.reason}</p>
            {t.top.length ? <p className="mt-2 text-pot-muted">Largest: {t.top.map(c => `${c.name} (${c.holdingsSol.toLocaleString('en-US', { maximumFractionDigits: 0 })} SOL)`).join(', ')}.</p> : null}
          </div>
        </section>
      ) : null}

      <Legend />

      {garden.warnings.length ? <ul className="mt-6 list-disc pl-5 text-xs text-pot-muted">{garden.warnings.map(w => <li key={w}>{w}</li>)}</ul> : null}

      <p className="mt-8 text-xs text-pot-muted">
        {ATTRIBUTION}{' '}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="underline">(CoinGecko API)</a>.
        Pots, stages and conditions are computed by PotBot from that data. Analytics only, not investment advice.
      </p>
    </div>
  )
}
