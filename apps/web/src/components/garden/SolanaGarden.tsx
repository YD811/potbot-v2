'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ATTRIBUTION, GARDEN_DISCLAIMER, POTS, RULES, SEASON_COPY, SEASON_NAME, STAGES, type Condition, type Season } from '@/lib/garden/config'
import { memberWeights, weightSlices } from '@/lib/garden/state'
import type { GardenPot, GardenSnapshot, GardenToken } from '@/lib/garden/types'
import { usdCompact, utc } from '@/components/long-tail/format'
import { Plant, Sprite } from './Plant'
import { HybridRow } from './Hybrid'
import { MOOD_ART, MOOD_LABEL, moodFor, speciesForSector, TREASURY_ART, type ArtSpecies } from '@/lib/garden/garden-art'
import { NOT_ENOUGH_ASSETS } from '@/lib/garden/potfolio-link'
import { potInsight, type PotInsight } from '@/lib/garden/insight'
import { GardenOverview, GardenSections } from './Overview'
import { SeasonChip, SeasonHero, SeasonLegend, seasonBed, vsSolanaText } from './Climate'

const CONDITION_COPY: Record<Condition, { label: string; dot: string; rule: string }> = {
  rising: { label: 'Blooming', dot: '#5E8F3A', rule: `market cap +${RULES.risingAt7d * 100}% or more in 7 days` },
  healthy: { label: 'Healthy', dot: '#9A8F7E', rule: 'anything in between' },
  frozen: { label: 'Frozen', dot: '#4C8FC4', rule: `market cap moved less than ±${RULES.frozenBand14d * 100}% in 14 days: it stopped growing` },
  wilting: { label: 'Wilting', dot: '#D2603A', rule: `market cap ${RULES.wiltingAt7d * 100}% or worse in 7 days` },
}

const signed = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

/** Condition chip: the colour is a dot, the word stays in ink so it reads in both themes. */
export function Badge({ condition }: { condition: Condition }) {
  const c = CONDITION_COPY[condition]
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-pot-border px-2.5 py-0.5 text-sm text-pot-ink">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.dot }} aria-hidden />
      {c.label}
    </span>
  )
}

/** One line that says how a Pot is doing: "Wilting · -15.1% 7d". */
export function StatusLine({ pot, className = '' }: { pot: Pick<GardenPot, 'condition' | 'change7d' | 'change14d'>; className?: string }) {
  const c = CONDITION_COPY[pot.condition]
  const frozen = pot.condition === 'frozen'
  return (
    <span className={`inline-flex items-center gap-2 text-pot-ink ${className}`}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.dot }} aria-hidden />
      <span><span className="font-semibold">{c.label}</span> · <span className="tabular-nums">{signed(frozen ? pot.change14d : pot.change7d)}</span> {frozen ? '14d' : '7d'}</span>
    </span>
  )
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

const speciesOf = speciesForSector

/** A Pot in the garden: compact, plant on the left, numbers and the reason on the right. Links to its own page. */
function PotCard({ pot, season = null, vsSolana = null, trend30d = null, index = 0 }: { pot: GardenPot; season?: Season | null; vsSolana?: 'ahead' | 'with' | 'behind' | null; trend30d?: number | null; index?: number }) {
  const insight = potInsight(pot)
  return (
    <Link
      id={`pot-${pot.id}`}
      href={`/portfolios/garden/${pot.id}`}
      className="garden-card flex h-full scroll-mt-32 overflow-hidden rounded-2xl border border-pot-border bg-pot-card text-left hover:border-pot-accent/60 focus-visible:border-pot-accent focus-visible:outline-none"
    >
      <div className="w-1.5 shrink-0" style={{ backgroundColor: pot.color }} aria-hidden />
      <div className="relative flex w-[92px] shrink-0 items-end justify-center px-1 pt-3 sm:w-[108px]" style={seasonBed(season)}>
        <Plant stage={pot.stage} condition={pot.condition} species={speciesOf(pot.id)} alt={`${pot.name}: ${pot.stageName}, ${CONDITION_COPY[pot.condition].label}`} size="fill" sway swayDelay={-index * 0.9} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-display text-lg font-semibold tracking-[-0.01em] text-pot-ink">{pot.name}</span>
          {season ? <SeasonChip season={season} /> : null}
        </div>
        <StatusLine pot={pot} className="text-sm" />
        <span className="text-sm tabular-nums text-pot-muted">
          30d {signed(trend30d)} · {usdCompact(pot.marketCapUsd)}{vsSolanaText(vsSolana) ? ` · ${vsSolanaText(vsSolana)}` : ''}
        </span>
        <span className="mt-1 hidden text-sm text-pot-ink md:line-clamp-2">{insight.text}</span>
      </div>
    </Link>
  )
}

const pct = (w: number) => `${(w * 100).toFixed(1)}%`
const priceUsd = (v: number | null) =>
  v === null ? 'n/a' : v >= 1 ? `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : `$${v.toLocaleString('en-US', { maximumSignificantDigits: 4 })}`

/** Token weights of a Pot as a donut: one slice per token, shades of the sector colour, largest first. */
export function WeightDonut({ pot }: { pot: GardenPot }) {
  const slices = weightSlices(pot.members)
  if (!slices.length) return null
  const R = 15.9155 // circumference 100, so a slice's dash length is its percentage
  const GAP = slices.length > 1 ? 0.6 : 0
  // Largest slice is the full sector colour; the rest step down. "Other" is always neutral grey.
  const shade = (i: number, key: string) => (key === 'other' ? { color: '#9A9A9A', opacity: 0.55 } : { color: pot.color, opacity: Math.max(0.28, 1 - i * (0.72 / Math.max(slices.length - 1, 1))) })
  let offset = 25 // start at 12 o'clock
  return (
    <figure className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <svg viewBox="0 0 42 42" className="h-40 w-40 shrink-0" role="img" aria-label={`Token weights in the ${pot.name} Pot: ${slices.map(s => `${s.label} ${pct(s.weight)}`).join(', ')}`}>
        {slices.map((s, i) => {
          const len = Math.max(0, s.weight * 100 - GAP)
          const el = (
            <circle key={s.key} cx="21" cy="21" r={R} fill="none" stroke={shade(i, s.key).color} strokeOpacity={shade(i, s.key).opacity} strokeWidth="6.5" strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={offset}>
              <title>{`${s.label}: ${pct(s.weight)}`}</title>
            </circle>
          )
          offset -= s.weight * 100
          return el
        })}
        <text x="21" y="20.2" textAnchor="middle" fill="currentColor" className="text-pot-ink" style={{ fontSize: 5, fontWeight: 600 }}>{pot.members.length}</text>
        <text x="21" y="25" textAnchor="middle" fill="currentColor" className="text-pot-muted" style={{ fontSize: 2.8 }}>tokens</text>
      </svg>
      <figcaption className="w-full">
        <div className="text-sm text-pot-muted">Token weights (market cap, no token above {RULES.tokenWeightCap * 100}%)</div>
        <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          {slices.map((s, i) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: shade(i, s.key).color, opacity: shade(i, s.key).opacity }} aria-hidden />
              <span className="truncate text-pot-ink">{s.label}{s.key === 'other' ? ` (${s.tokens})` : ''}</span>
              <span className="ml-auto tabular-nums text-pot-muted">{pct(s.weight)}</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  )
}

/** One token of a Pot. Hover, keyboard focus or a tap opens a small card with its market data. */
function TokenRow({ token: t, weight, openUp }: { token: GardenToken; weight: number; openUp: boolean }) {
  const [open, setOpen] = useState(false)
  const url = `https://www.coingecko.com/en/coins/${t.id}`
  return (
    <li
      className="relative border-t border-pot-border"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }}
    >
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        onFocus={() => setOpen(true)}
        aria-expanded={open}
        className="grid w-full grid-cols-[minmax(0,1fr)_5.5rem_4rem_4rem] items-center gap-x-3 py-1.5 text-left text-sm sm:grid-cols-[minmax(0,1fr)_6rem_4.5rem_4.5rem_4.5rem]"
      >
        <span className="flex min-w-0 items-center gap-2 text-pot-ink">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {t.image ? <img src={t.image} alt="" className="h-4 w-4 shrink-0 rounded-full" loading="lazy" /> : <span className="h-4 w-4 shrink-0 rounded-full border border-pot-border" />}
          <span className="font-medium">{t.symbol}</span>
          <span className="truncate text-pot-muted">{t.name}</span>
        </span>
        <span className="text-right tabular-nums">{usdCompact(t.marketCapUsd)}</span>
        <span className="text-right tabular-nums">{pct(weight)}</span>
        <span className="text-right tabular-nums">{signed(t.change7d)}</span>
        <span className="hidden text-right tabular-nums sm:block">{signed(t.change14d)}</span>
      </button>
      {open ? (
        <div role="group" aria-label={`${t.name} market data`} className={`absolute left-0 z-30 w-72 max-w-[calc(100vw-3rem)] rounded-xl border border-pot-border bg-pot-card p-3 text-sm shadow-lg ${openUp ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {t.image ? <img src={t.image} alt="" className="h-6 w-6 rounded-full" /> : null}
            <span className="truncate font-semibold text-pot-ink">{t.name}</span>
            <span className="text-pot-muted">{t.symbol}</span>
            <span className="ml-auto text-base font-semibold tabular-nums text-pot-ink">{priceUsd(t.priceUsd)}</span>
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
            <dt className="text-pot-muted">Market cap</dt><dd className="text-right tabular-nums text-pot-ink">{usdCompact(t.marketCapUsd)}</dd>
            <dt className="text-pot-muted">Volume 24h</dt><dd className="text-right tabular-nums text-pot-ink">{usdCompact(t.volume24hUsd)}</dd>
            {t.change24h !== undefined && t.change24h !== null ? (<><dt className="text-pot-muted">24 hours</dt><dd className="text-right tabular-nums text-pot-ink">{signed(t.change24h)}</dd></>) : null}
            <dt className="text-pot-muted">7 days</dt><dd className="text-right tabular-nums text-pot-ink">{signed(t.change7d)}</dd>
            <dt className="text-pot-muted">14 days</dt><dd className="text-right tabular-nums text-pot-ink">{signed(t.change14d)}</dd>
            <dt className="text-pot-muted">Weight in this Pot</dt><dd className="text-right tabular-nums text-pot-ink">{pct(weight)}</dd>
          </dl>
          <a href={url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-pot-accent underline">View on CoinGecko</a>
        </div>
      ) : null}
    </li>
  )
}

/** Plain-English read of a sector Pot, from its own numbers. */
function plainSummary(pot: GardenPot, insight: PotInsight, vs: 'ahead' | 'with' | 'behind' | null, solana7d: number | null): string {
  const state = CONDITION_COPY[pot.condition].label.toLowerCase()
  const parts = [`${pot.name} is ${state}: its market cap moved ${signed(pot.change7d)} in 7 days`]
  if (vs && solana7d !== null) parts[0] += vs === 'with' ? `, in line with Solana (${signed(solana7d)})` : vs === 'ahead' ? `, ahead of Solana (${signed(solana7d)})` : `, behind Solana (${signed(solana7d)})`
  const s: string[] = [parts[0] + '.']
  if (insight.driver) s.push(`${insight.driver.name} (${insight.driver.symbol}, ${Math.round(insight.driver.weight * 100)}% of the Pot) did the most, ${signed(insight.driver.change7d)}.`)
  if (insight.breadth.total) s.push(`${insight.breadth.up} of ${insight.breadth.total} tokens went up.`)
  return s.join(' ')
}

/** Facts worth a second look. Thresholds are fixed rules, not advice. */
function riskFlags(pot: GardenPot, insight: PotInsight): string[] {
  const out: string[] = []
  const w = memberWeights(pot.members)
  const top = Math.max(0, ...w)
  if (top >= 0.3) out.push(`Concentrated: one token is ${Math.round(top * 100)}% of the Pot`)
  if (pot.members.length < 6) out.push(`Only ${pot.members.length} tokens`)
  if (insight.turnover24h !== null && insight.turnover24h < 0.01) out.push('Thin trading: under 1% of market cap in 24h')
  if (insight.breadth.total && insight.breadth.up / insight.breadth.total <= 0.25 && (pot.change7d ?? 0) < 0) out.push('Broad sell-off: most tokens down')
  return out
}

/** What moved the Pot over 7 days: each token's weight × its change, in points of the Pot, biggest first. */
function Contributors({ pot }: { pot: GardenPot }) {
  const w = memberWeights(pot.members)
  const rows = pot.members
    .map((t, i) => ({ t, c: t.change7d === null ? null : w[i] * t.change7d }))
    .filter((r): r is { t: GardenToken; c: number } => r.c !== null)
    .sort((a, b) => Math.abs(b.c) - Math.abs(a.c))
  if (!rows.length) return null
  const scale = Math.max(...rows.map(r => Math.abs(r.c)), 0.001)
  return (
    <figure>
      <figcaption className="text-sm text-pot-muted">What moved the Pot, 7 days (points of the Pot = weight × change)</figcaption>
      <ul className="mt-3 space-y-1.5">
        {rows.map(({ t, c }) => (
          <li key={t.id} className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-2 text-sm">
            <span className="truncate font-medium text-pot-ink">{t.symbol}</span>
            <span className="relative h-3 rounded-full bg-pot-border/50" role="img" aria-label={`${t.symbol}: ${(c * 100).toFixed(1)} points`}>
              <span className="absolute inset-y-0 left-1/2 w-px bg-pot-muted/50" />
              <span className="absolute inset-y-0 rounded-full" style={{ backgroundColor: c >= 0 ? '#5E8F3A' : '#D2603A', width: `${(Math.abs(c) / scale) * 50}%`, ...(c >= 0 ? { left: '50%' } : { right: '50%' }) }} />
            </span>
            <span className="text-right tabular-nums text-pot-ink">{Math.abs(c) < 0.0005 ? '0.0' : `${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}`} pts</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

export function PotDetail({ pot, potfolioHref = null, makeHref, climate = null, solana7d = null }: { pot: GardenPot; potfolioHref?: string | null; /** Prefilled create link; null = too few assets map; undefined = hide. */ makeHref?: string | null; climate?: { season: Season | null; vsSolana: 'ahead' | 'with' | 'behind' | null; trend30d?: number | null } | null; /** Solana as a whole over 7 days, for comparison. */ solana7d?: number | null }) {
  const insight = potInsight(pot)
  const vol24h = pot.members.reduce((a, t) => a + (t.volume24hUsd || 0), 0)
  const flags = riskFlags(pot, insight)
  const next = pot.stage < 6 ? STAGES[pot.stage] : null
  const weights = memberWeights(pot.members)
  const mood = moodFor(pot.condition, pot.change7d)
  const stat = 'font-mono text-2xl font-medium tabular-nums text-pot-ink'
  return (
    <section className="mt-6 overflow-hidden rounded-3xl border border-pot-border bg-pot-card">
      <div className="h-1.5 w-full" style={{ backgroundColor: pot.color }} aria-hidden />
      <div className="flex flex-col md:flex-row">
        <div className="flex items-end justify-center px-6 pt-6 md:w-[340px] md:shrink-0" style={seasonBed(climate?.season)}>
          <Plant stage={pot.stage} condition={pot.condition} species={speciesOf(pot.id)} alt={`${pot.name}: ${pot.stageName}, ${CONDITION_COPY[pot.condition].label}`} size="xl" priority sway className="max-md:!w-44" />
        </div>
        <div className="min-w-0 flex-1 p-5 sm:p-7">
          <h1 className="font-display text-3xl font-semibold tracking-[-0.02em] text-pot-ink sm:text-4xl">{pot.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-base">
            <StatusLine pot={pot} />
            {climate?.season ? <SeasonChip season={climate.season} /> : null}
            {vsSolanaText(climate?.vsSolana ?? null) ? <span className="text-sm text-pot-muted">{vsSolanaText(climate?.vsSolana ?? null)}</span> : null}
          </p>
          <p className="mt-4 rounded-2xl border border-pot-border bg-pot-dark/40 p-4 text-base leading-relaxed text-pot-ink">{plainSummary(pot, insight, climate?.vsSolana ?? null, solana7d)}</p>
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
            <div><dt className="text-sm text-pot-muted">7 days</dt><dd className={stat}>{signed(pot.change7d)}</dd>{solana7d !== null ? <dd className="text-sm text-pot-muted">Solana {signed(solana7d)}</dd> : null}</div>
            <div><dt className="text-sm text-pot-muted">30 days</dt><dd className={stat}>{signed(climate?.trend30d ?? null)}</dd><dd className="text-sm text-pot-muted">14d {signed(pot.change14d)}</dd></div>
            <div><dt className="text-sm text-pot-muted">Market cap</dt><dd className={stat}>{usdCompact(pot.marketCapUsd)}</dd><dd className="text-sm text-pot-muted">{pot.stageName} · size {pot.stage}/6</dd></div>
            <div><dt className="text-sm text-pot-muted">Traded, 24h</dt><dd className={stat}>{usdCompact(vol24h)}</dd>{insight.turnover24h !== null ? <dd className="text-sm text-pot-muted">{(insight.turnover24h * 100).toFixed(1)}% of market cap</dd> : null}</div>
          </dl>
          {flags.length ? (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Things to know">
              {flags.map(f => <li key={f} className="rounded-full border border-pot-amber/60 px-2.5 py-0.5 text-sm text-pot-ink">{f}</li>)}
            </ul>
          ) : null}
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <div><div className="text-sm text-pot-muted">Market cap, last 7 days</div><Spark values={pot.daily} color={pot.color} /></div>
            {next ? (
              <div>
                <div className="flex justify-between text-sm text-pot-muted"><span>To {next.name}</span><span className="tabular-nums">{usdCompact(next.minUsd)}</span></div>
                <div className="mt-3 h-2 rounded-full bg-pot-border"><div className="h-2 rounded-full" style={{ width: `${Math.round(pot.progress * 100)}%`, backgroundColor: pot.color }} /></div>
              </div>
            ) : null}
          </div>
          {potfolioHref || makeHref !== undefined ? (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {potfolioHref ? <Link href={potfolioHref} className="btn-primary inline-flex min-h-[44px] items-center px-5 text-sm">Hold as one token</Link> : null}
              {makeHref ? (
                <Link href={makeHref} className="inline-flex min-h-[44px] items-center rounded-full border border-pot-border px-5 text-sm font-semibold text-pot-ink transition hover:border-pot-accent">Make this a POTfolio</Link>
              ) : makeHref === null ? (
                <>
                  <button type="button" disabled aria-describedby={`make-${pot.id}`} className="inline-flex min-h-[44px] cursor-not-allowed items-center rounded-full border border-pot-border px-5 text-sm font-semibold text-pot-muted">Make this a POTfolio</button>
                  <span id={`make-${pot.id}`} className="text-sm text-pot-muted">{NOT_ENOUGH_ASSETS}</span>
                </>
              ) : null}
              <span className="text-sm text-pot-muted">Devnet, test tokens only.</span>
            </div>
          ) : null}
        </div>
      </div>
      {pot.members.length ? (
        <div className="border-t border-pot-border p-5 sm:p-7">
          <div className="grid gap-8 lg:grid-cols-2">
            <Contributors pot={pot} />
            <WeightDonut pot={pot} />
          </div>
          <div className="mt-6">
            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_4rem_4rem] gap-x-3 pb-1 text-sm text-pot-muted sm:grid-cols-[minmax(0,1fr)_6rem_4.5rem_4.5rem_4.5rem]">
              <span>Token</span><span className="text-right">Market cap</span><span className="text-right">Weight</span><span className="text-right">7d</span><span className="hidden text-right sm:block">14d</span>
            </div>
            <ul>
              {pot.members.map((t, i) => <TokenRow key={t.id} token={t} weight={weights[i]} openUp={pot.members.length > 6 && i >= pot.members.length - 4} />)}
            </ul>
          </div>
        </div>
      ) : null}
      <details className="group border-t border-pot-border px-5 py-4 sm:px-7">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-base font-semibold text-pot-ink">How this Pot works<span className="text-pot-muted transition group-open:rotate-45" aria-hidden>+</span></summary>
        <ul className="mt-2 list-disc space-y-2 pb-2 pl-5 text-sm text-pot-muted">
          <li>{pot.blurb} Top {pot.members.length} Solana tokens by market cap{pot.category ? ` from the CoinGecko category “${pot.category}”` : ''}.</li>
          <li>{pot.reason}</li>
          {climate?.season ? <li>Sector season {SEASON_NAME[climate.season]}: {SEASON_COPY[climate.season].replace(/^./, c => c.toLowerCase())}.</li> : null}
          <li className="flex items-center gap-2"><Sprite path={MOOD_ART[mood]} alt="" size="xs" ground={false} className="!w-7" /><span>Mood: {MOOD_LABEL[mood]}. It follows the same numbers as the condition.</span></li>
          <li>Weights follow market cap, with no token above {RULES.tokenWeightCap * 100}%. Hover or tap a token for its market data.</li>
          <li>“Make this a POTfolio” opens the builder with this sector&apos;s largest tokens that exist on devnet, weights by market cap.</li>
        </ul>
      </details>
      <p className="border-t border-pot-border px-5 py-4 text-sm text-pot-muted sm:px-7">{ATTRIBUTION}. {GARDEN_DISCLAIMER}</p>
    </section>
  )
}

/** The rules behind sizes, conditions and seasons, folded away by default. */
export function HowItWorks({ seasons = false, species = null, stage = 4 }: { seasons?: boolean; species?: ArtSpecies | null; stage?: 1 | 2 | 3 | 4 | 5 | 6 }) {
  return (
    <details className="group mt-8 rounded-3xl border border-pot-border bg-pot-card px-5 py-3 sm:px-7">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-base font-semibold text-pot-ink">How the garden works: sizes, conditions and seasons<span className="text-pot-muted transition group-open:rotate-45" aria-hidden>+</span></summary>
      <Legend seasons={seasons} species={species} stage={stage} />
      <div className="h-4" />
    </details>
  )
}

export function Legend({ seasons = false, species = null, stage = 4 }: { seasons?: boolean; /** Draw the legend with this Pot's flower. */ species?: ArtSpecies | null; stage?: 1 | 2 | 3 | 4 | 5 | 6 }) {
  return (
    <section className="mt-4 grid gap-6 md:grid-cols-2 [&>*]:min-w-0">
      <div className="rounded-2xl border border-pot-border bg-pot-card p-5">
        <h3 className="font-semibold text-pot-ink">Size = how big the Pot is</h3>
        <div className="mt-3 grid grid-cols-6 items-end gap-1">
          {STAGES.map(s => (
            <div key={s.id} className="flex min-w-0 flex-col items-center text-center">
              <Plant stage={s.id} condition="healthy" species={species} alt={s.name} size="fill" className="max-w-[48px]" />
              <span className="mt-1 text-sm leading-tight text-pot-ink ">{s.name}</span>
              <span className="text-sm text-pot-muted">{s.minUsd ? `${usdCompact(s.minUsd)}+` : '<$50M'}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-pot-muted">A Pot moves up only after {RULES.stageConfirmDays} days in a row above the next floor, and down only after {RULES.stageConfirmDays} days {RULES.stageDownBuffer * 100}% below its own floor.</p>
      </div>
      <div className="rounded-2xl border border-pot-border bg-pot-card p-5">
        <h3 className="font-semibold text-pot-ink">Condition = what the market cap did lately</h3>
        <ul className="mt-3 space-y-2 text-sm">
          {(['wilting', 'rising', 'frozen', 'healthy'] as Condition[]).map(c => (
            <li key={c} className="flex items-center gap-3"><Plant stage={stage} condition={c} species={species} alt="" size="xs" className="!w-9" /><Badge condition={c} /><span className="text-pot-muted">{CONDITION_COPY[c].rule}</span></li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-pot-muted">Checked in this order; the first match wins. Changes are weighted by market cap, with no token above {RULES.tokenWeightCap * 100}% of its Pot, and use price change over the window (constant supply).</p>
      </div>
      {seasons ? <SeasonLegend /> : null}
    </section>
  )
}

export function SolanaGarden({ garden, error }: { garden: GardenSnapshot | null; error: string | null }) {
  const pots = garden?.pots ?? []

  if (!garden) {
    return <p className="rounded-2xl border border-pot-accent/50 bg-pot-card p-4 text-sm text-pot-ink">{error ?? 'Garden is unavailable right now.'} Try again in a minute.</p>
  }
  const t = garden.treasury
  // A sector without enough tokens has nothing to show: it is listed in one line, not drawn as an empty pot.
  const ok = pots.filter(p => p.status === 'ok')
  const thin = pots.filter(p => p.status !== 'ok')
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-pot-muted">
        <span className={`rounded-full border px-2.5 py-0.5 text-pot-ink ${garden.mode === 'live' ? 'border-pot-green/60' : 'border-pot-amber/60'}`}>
          {garden.mode === 'live' ? 'Live CoinGecko data' : 'Recorded CoinGecko snapshot'}
        </span>
        <span>Updated {utc(garden.observedAt)}</span>
      </div>

      {garden.climate ? <SeasonHero climate={garden.climate} observedAt={garden.observedAt} /> : null}

      <GardenSections hybrid={!!garden.hybrid?.length} treasury={!!t} />

      <GardenOverview pots={ok} climate={garden.climate ?? null} />

      <section id="garden" className="mt-10 scroll-mt-24" aria-labelledby="garden-title">
        <h2 id="garden-title" className="text-xl font-semibold text-pot-ink">The garden</h2>
        <p className="mt-1 text-sm text-pot-muted">Plant size is the sector&apos;s market cap, its condition is what that market cap did lately. Open a plant for its tokens.</p>
        <div className="mt-4 grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 xl:grid-cols-3">
          {ok.map((p, i) => <PotCard key={p.id} pot={p} index={i} season={garden.climate?.sectors[p.id]?.season ?? null} vsSolana={garden.climate?.sectors[p.id]?.vsSolana ?? null} trend30d={garden.climate?.sectors[p.id]?.trend30d ?? null} />)}
        </div>
        {thin.length ? (
          <p className="mt-3 text-sm text-pot-muted">
            Not planted yet: {thin.map(p => `${p.name} (${p.members.length} of ${RULES.minMembers} tokens with CoinGecko data on Solana)`).join(', ')}. A sector gets a plant once it has enough tokens.
          </p>
        ) : null}
        <p className="mt-3 text-sm text-pot-muted">{GARDEN_DISCLAIMER}</p>
      </section>

      <HybridRow pots={garden.hybrid ?? []} />

      {t ? (
        <section id="treasury" className="mt-10 flex scroll-mt-24 flex-col items-center gap-5 rounded-2xl border border-pot-border bg-pot-card p-5 md:flex-row">
          <Sprite path={TREASURY_ART} alt="A tree of coins in a pot: SOL treasuries" size="sm" />
          <div className="flex-1 text-sm">
            <div className="flex items-center gap-2"><h2 className="text-lg font-semibold text-pot-ink">{t.name}</h2><Badge condition={t.condition} /></div>
            <p className="text-pot-muted">{t.blurb}</p>
            <p className="mt-2 text-pot-ink">{t.holdingsSol.toLocaleString('en-US', { maximumFractionDigits: 0 })} SOL held by {t.companies} public companies, worth {usdCompact(t.valueUsd)}. {t.reason}</p>
            {t.top.length ? <p className="mt-2 text-pot-muted">Largest: {t.top.map(c => `${c.name} (${c.holdingsSol.toLocaleString('en-US', { maximumFractionDigits: 0 })} SOL)`).join(', ')}.</p> : null}
          </div>
        </section>
      ) : null}

      <div id="rules" className="scroll-mt-24"><HowItWorks seasons={!!garden.climate} /></div>

      {garden.warnings.length ? <ul className="mt-6 list-disc pl-5 text-sm text-pot-muted">{garden.warnings.map(w => <li key={w}>{w}</li>)}</ul> : null}

      <p className="mt-8 text-sm text-pot-muted">
        {ATTRIBUTION}{' '}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="underline">(CoinGecko API)</a>.
        Pots, stages and conditions are computed by PotBot from that data. {GARDEN_DISCLAIMER}
      </p>
    </div>
  )
}
