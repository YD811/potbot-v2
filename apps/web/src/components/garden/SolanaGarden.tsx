'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ATTRIBUTION, GARDEN_DISCLAIMER, POTS, RULES, SEASON_COPY, SEASON_NAME, STAGES, type Condition, type Season } from '@/lib/garden/config'
import { memberWeights, weightSlices } from '@/lib/garden/state'
import type { GardenPot, GardenSnapshot, GardenToken } from '@/lib/garden/types'
import { usdCompact, utc } from '@/components/long-tail/format'
import { Plant, Sprite } from './Plant'
import { HybridCard, HybridNote } from './Hybrid'
import { MOOD_ART, MOOD_LABEL, moodFor, speciesForSector, TREASURY_ART, type ArtSpecies } from '@/lib/garden/garden-art'
import { NOT_ENOUGH_ASSETS } from '@/lib/garden/potfolio-link'
import { potInsight, type PotInsight } from '@/lib/garden/insight'
import { ENTRY_FEE_BPS, EXIT_FEE_BPS } from '@/lib/pot-index/fees'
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
    <figure className="flex shrink-0 flex-col items-center gap-2">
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
      <figcaption className="max-w-[10rem] text-center text-sm text-pot-muted sm:text-left">Weights by market cap, no token above {RULES.tokenWeightCap * 100}%</figcaption>
    </figure>
  )
}

/** One token of a Pot. Hover, keyboard focus or a tap opens a small card with its market data. */
function TokenRow({ token: t, weight, openUp, scale }: { token: GardenToken; weight: number; openUp: boolean; /** Largest |weight × 7d| in the Pot, for the bar. */ scale: number }) {
  const effect = t.change7d === null ? null : weight * t.change7d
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
        className="grid w-full grid-cols-[minmax(0,1fr)_3.5rem_4rem_6.5rem] items-center gap-x-3 py-1.5 text-left text-sm sm:grid-cols-[minmax(0,1fr)_4rem_4.5rem_10rem_5.5rem]"
      >
        <span className="flex min-w-0 items-center gap-2 text-pot-ink">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {t.image ? <img src={t.image} alt="" className="h-4 w-4 shrink-0 rounded-full" loading="lazy" /> : <span className="h-4 w-4 shrink-0 rounded-full border border-pot-border" />}
          <span className="font-medium">{t.symbol}</span>
          <span className="hidden truncate text-pot-muted 2xl:inline">{t.name}</span>
        </span>
        <span className="text-right tabular-nums">{pct(weight)}</span>
        <span className="text-right tabular-nums">{signed(t.change7d)}</span>
        <span className="flex items-center gap-2">
          <span className="relative hidden h-2.5 flex-1 rounded-full bg-pot-border/50 sm:block" aria-hidden>
            <span className="absolute inset-y-0 left-1/2 w-px bg-pot-muted/50" />
            {effect !== null ? <span className="absolute inset-y-0 rounded-full" style={{ backgroundColor: effect >= 0 ? '#5E8F3A' : '#D2603A', width: `${(Math.abs(effect) / scale) * 50}%`, ...(effect >= 0 ? { left: '50%' } : { right: '50%' }) }} /> : null}
          </span>
          <span className="w-14 text-right tabular-nums">{effect === null ? 'n/a' : Math.abs(effect) < 0.0005 ? '0.0%' : signed(effect)}</span>
        </span>
        <span className="hidden text-right tabular-nums sm:block">{usdCompact(t.marketCapUsd)}</span>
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

export function PotDetail({ pot, potfolioHref = null, makeHref, climate = null, solana7d = null }: { pot: GardenPot; potfolioHref?: string | null; /** Prefilled create link; null = too few assets map; undefined = hide. */ makeHref?: string | null; climate?: { season: Season | null; vsSolana: 'ahead' | 'with' | 'behind' | null; trend30d?: number | null } | null; /** Solana as a whole over 7 days, for comparison. */ solana7d?: number | null }) {
  const insight = potInsight(pot)
  const vol24h = pot.members.reduce((a, t) => a + (t.volume24hUsd || 0), 0)
  const flags = riskFlags(pot, insight)
  const effectScale = Math.max(0.001, ...pot.members.map((t, i) => (t.change7d === null ? 0 : Math.abs(memberWeights(pot.members)[i] * t.change7d))))
  const next = pot.stage < 6 ? STAGES[pot.stage] : null
  const weights = memberWeights(pot.members)
  const mood = moodFor(pot.condition, pot.change7d)
  const stat = 'font-mono text-xl font-medium tabular-nums text-pot-ink'
  return (
    <section className="mt-6 overflow-hidden rounded-3xl border border-pot-border bg-pot-card">
      <div className="h-1.5 w-full" style={{ backgroundColor: pot.color }} aria-hidden />
      <div className="flex flex-col md:flex-row">
        <div className="flex items-end justify-center px-6 pt-6 md:w-[260px] md:shrink-0" style={seasonBed(climate?.season)}>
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
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            <div><dt className="text-sm text-pot-muted">7 days</dt><dd className={stat}>{signed(pot.change7d)}</dd>{solana7d !== null ? <dd className="text-sm text-pot-muted">Solana {signed(solana7d)}</dd> : null}</div>
            <div><dt className="text-sm text-pot-muted">30 days</dt><dd className={stat}>{signed(climate?.trend30d ?? null)}</dd><dd className="text-sm text-pot-muted">14d {signed(pot.change14d)}</dd></div>
            <div><dt className="text-sm text-pot-muted">Market cap</dt><dd className={stat}>{usdCompact(pot.marketCapUsd)}</dd><dd className="text-sm text-pot-muted">{pot.stageName} · sector size {pot.stage}/6, by market cap</dd></div>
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
              {potfolioHref ? <a href={potfolioHref} className="btn-primary inline-flex min-h-[44px] items-center px-5 text-sm">Buy as one token</a> : null}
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
          <div className="flex flex-col gap-6 md:flex-row md:items-start">
            <WeightDonut pot={pot} />
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-pot-ink">The {pot.members.length} tokens and what each did to the Pot</h2>
              <p className="mt-1 text-sm text-pot-muted">
                “Effect on Pot” = the token&apos;s weight × its 7-day change: how much of the Pot&apos;s {signed(pot.change7d)} came from it.
                {insight.driver ? ` ${insight.driver.symbol} is ${Math.round(insight.driver.weight * 100)}% of the Pot and moved ${signed(insight.driver.change7d)}, so it accounts for ${signed(insight.driver.weight * insight.driver.change7d)}.` : ''}
              </p>
              <div className={`mt-3 grid ${'grid-cols-[minmax(0,1fr)_3.5rem_4rem_6.5rem] sm:grid-cols-[minmax(0,1fr)_4rem_4.5rem_10rem_5.5rem]'} gap-x-3 pb-1 text-sm text-pot-muted`}>
                <span>Token</span><span className="text-right">Weight</span><span className="text-right">7d</span><span className="text-right">Effect on Pot</span><span className="hidden text-right sm:block">Market cap</span>
              </div>
              <ul>
                {pot.members.map((t, i) => <TokenRow key={t.id} token={t} weight={weights[i]} scale={effectScale} openUp={pot.members.length > 6 && i >= pot.members.length - 4} />)}
              </ul>
              <p className="mt-2 text-sm text-pot-muted">Hover or tap a token for price, volume and 14-day change.</p>
            </div>
          </div>
        </div>
      ) : null}
      <details className="group border-t border-pot-border px-5 py-4 sm:px-7">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-base font-semibold text-pot-ink">How this Pot works<span className="text-pot-muted transition group-open:rotate-45" aria-hidden>+</span></summary>
        <div className="grid gap-6 pb-2 pt-2 text-sm text-pot-muted md:grid-cols-2">
          <div>
            <h3 className="font-semibold text-pot-ink">What is in it</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>{pot.blurb} The top {pot.members.length} Solana tokens by market cap{pot.category ? ` in the CoinGecko category “${pot.category}”` : ''}, re-read every 15 minutes.</li>
              <li>Weights follow market cap, no token above {RULES.tokenWeightCap * 100}%, so one large token cannot be the whole Pot.</li>
              <li>{pot.reason}</li>
              {climate?.season ? <li>Season {SEASON_NAME[climate.season]}: {SEASON_COPY[climate.season].replace(/^./, c => c.toLowerCase())}.</li> : null}
              <li className="flex items-center gap-2 [list-style:none] -ml-5"><Sprite path={MOOD_ART[mood]} alt="" size="xs" ground={false} className="!w-7" /><span>Mood: {MOOD_LABEL[mood]}, from the same numbers as the condition.</span></li>
            </ul>
          </div>
          <div>
            <h3 className="font-semibold text-pot-ink">Holding it as one token</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>Deposit USDC, get the Pot&apos;s index token, minted at the value of the basket. The program then buys the tokens at the Pot&apos;s weights.</li>
              <li>The tradable Pot holds the sector&apos;s 3 or 4 largest tokens (the program&apos;s limit), at the same capped weights.</li>
              <li>Redeem any time for the tokens themselves or for USDC. Exits cannot be paused.</li>
              <li>Fees: {ENTRY_FEE_BPS / 100}% on deposit, {EXIT_FEE_BPS / 100}% on exit (it stays with the holders who remain).</li>
              <li>The assets sit in program-owned accounts; nobody, PotBot included, can withdraw them.</li>
              <li>Devnet now: test tokens priced from the real ones via CoinGecko. Mainnet after the external audit.</li>
            </ul>
          </div>
        </div>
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

      <GardenSections treasury={!!t} />

      <GardenOverview pots={ok} hybrid={garden.hybrid ?? []} climate={garden.climate ?? null} />

      <section id="garden" className="mt-10 scroll-mt-24" aria-labelledby="garden-title">
        <h2 id="garden-title" className="text-xl font-semibold text-pot-ink">The garden</h2>
        <p className="mt-1 text-sm text-pot-muted">Plant size is the sector&apos;s market cap, its condition is what that market cap did lately. Open a plant for its tokens.</p>
        <div className="mt-4 grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 xl:grid-cols-3">
          {ok.map((p, i) => <PotCard key={p.id} pot={p} index={i} season={garden.climate?.sectors[p.id]?.season ?? null} vsSolana={garden.climate?.sectors[p.id]?.vsSolana ?? null} trend30d={garden.climate?.sectors[p.id]?.trend30d ?? null} />)}
          {(garden.hybrid ?? []).map((h, i) => <HybridCard key={`h-${h.id}`} pot={h} index={ok.length + i} />)}
        </div>
        {garden.hybrid?.length ? <HybridNote /> : null}
        {thin.length ? (
          <p className="mt-3 text-sm text-pot-muted">
            Not planted yet: {thin.map(p => `${p.name} (${p.members.length} of ${RULES.minMembers} tokens with CoinGecko data on Solana)`).join(', ')}. A sector gets a plant once it has enough tokens.
          </p>
        ) : null}
        <p className="mt-3 text-sm text-pot-muted">{GARDEN_DISCLAIMER}</p>
      </section>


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
