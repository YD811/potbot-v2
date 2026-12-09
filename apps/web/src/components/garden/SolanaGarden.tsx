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
import { SeasonHero, SeasonIcon, SeasonLegend, SectorStrip, seasonTint, vsSolanaText } from './Climate'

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

const speciesOf = speciesForSector

/** A Pot in the garden: a link to its own page, so opening it never lands off-screen. */
function PotCard({ pot, season = null, index = 0 }: { pot: GardenPot; season?: Season | null; index?: number }) {
  const nodata = pot.status === 'nodata'
  return (
    <Link
      id={`pot-${pot.id}`}
      href={`/portfolios/garden/${pot.id}`}
      style={seasonTint(season)}
      className="garden-card relative flex h-full min-h-[44px] scroll-mt-32 flex-col items-center rounded-2xl border border-pot-border bg-pot-card p-3 text-left hover:border-pot-accent/60 focus-visible:border-pot-accent focus-visible:outline-none"
    >
      {season ? <span className="absolute right-3 top-3" title={`Sector season: ${SEASON_NAME[season]}`}><SeasonIcon season={season} className="h-5 w-5" /></span> : null}
      <div className="flex w-full items-end justify-center px-[8%] pt-2">
        {nodata ? (
          <Plant stage={1} condition="nodata" alt={`${pot.name}: not enough data`} size="fill" />
        ) : (
          <Plant stage={pot.stage} condition={pot.condition} species={speciesOf(pot.id)} alt={`${pot.name}: ${pot.stageName}, ${CONDITION_COPY[pot.condition].label}`} size="fill" sway swayDelay={-index * 0.9} />
        )}
      </div>
      <div className="mt-2 w-full">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="flex min-w-0 basis-full items-center gap-1.5 font-semibold text-pot-ink sm:basis-0 sm:flex-1">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: pot.color }} aria-hidden />
            <span className="truncate">{pot.name}</span>
          </span>
          {nodata ? <span className="text-xs text-pot-muted">no data</span> : <Badge condition={pot.condition} />}
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-pot-muted">
          <span>{nodata ? `${pot.members.length} of ${RULES.minMembers} tokens needed` : `Size ${pot.stage}/6 ${pot.stageName} · ${usdCompact(pot.marketCapUsd)}`}</span>
          {nodata ? null : pot.condition === 'frozen' ? <span>14d {signed(pot.change14d)}</span> : <span>7d {signed(pot.change7d)}</span>}
        </div>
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
        <div className="text-xs text-pot-muted">Token weights (market cap, no token above {RULES.tokenWeightCap * 100}%)</div>
        <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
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
        <div role="group" aria-label={`${t.name} market data`} className={`absolute left-0 z-30 w-72 max-w-[calc(100vw-3rem)] rounded-xl border border-pot-border bg-pot-card p-3 text-xs shadow-lg ${openUp ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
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

export function PotDetail({ pot, potfolioHref = null, makeHref, climate = null }: { pot: GardenPot; potfolioHref?: string | null; /** Prefilled create link; null = too few assets map; undefined = hide. */ makeHref?: string | null; climate?: { season: Season | null; vsSolana: 'ahead' | 'with' | 'behind' | null } | null }) {
  const next = pot.stage < 6 ? STAGES[pot.stage] : null
  const weights = memberWeights(pot.members)
  return (
    <section className="mt-6 rounded-2xl border border-pot-border bg-pot-card p-5">
      {climate?.season ? (
        <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-pot-ink">
          <SeasonIcon season={climate.season} className="h-5 w-5" />
          <span><span className="font-semibold">Sector season: {SEASON_NAME[climate.season]}</span> — {SEASON_COPY[climate.season].replace(/^./, c => c.toLowerCase())}{vsSolanaText(climate.vsSolana) ? ` · ${vsSolanaText(climate.vsSolana)}` : ''}</span>
        </p>
      ) : null}
      <div className="flex flex-col gap-6 md:flex-row">
        <div className="flex justify-center md:w-64">
          <Plant stage={pot.stage} condition={pot.condition} species={speciesOf(pot.id)} alt={`${pot.name}: ${pot.stageName}, ${CONDITION_COPY[pot.condition].label}`} size="lg" priority sway />
        </div>
        <div className="flex-1">
          <h2 className="flex items-center gap-2 text-xl font-semibold text-pot-ink">
            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: pot.color }} aria-hidden />
            {pot.name} Pot
            <span className="ml-auto flex items-center gap-2 rounded-full border border-pot-border py-0.5 pl-1 pr-3 text-xs font-normal text-pot-muted" title="Mood follows the same numbers as the condition">
              <Sprite path={MOOD_ART[moodFor(pot.condition, pot.change7d)]} alt="" size="xs" className="!w-6" />
              Mood: <span className="text-pot-ink">{MOOD_LABEL[moodFor(pot.condition, pot.change7d)]}</span>
            </span>
          </h2>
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
          {potfolioHref ? (
            <p className="mt-4 text-sm">
              <Link href={potfolioHref} className="font-medium text-pot-accent underline">Hold this narrative as one token (devnet)</Link>
              <span className="ml-2 text-pot-muted">Test tokens only.</span>
            </p>
          ) : null}
          {makeHref !== undefined ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {makeHref ? (
                <Link href={makeHref} className="inline-flex min-h-[44px] items-center rounded-full border border-pot-accent px-5 text-sm font-semibold text-pot-accent transition hover:bg-pot-accent/10">Make this a POTfolio</Link>
              ) : (
                <>
                  <button type="button" disabled aria-describedby={`make-${pot.id}`} className="inline-flex min-h-[44px] cursor-not-allowed items-center rounded-full border border-pot-border px-5 text-sm font-semibold text-pot-muted opacity-70">Make this a POTfolio</button>
                  <span id={`make-${pot.id}`} className="text-sm text-pot-muted">{NOT_ENOUGH_ASSETS}</span>
                </>
              )}
              {makeHref ? <span className="text-sm text-pot-muted">Your own basket from this sector&apos;s largest tokens, weights by market cap. Devnet, test tokens only.</span> : null}
            </div>
          ) : null}
        </div>
      </div>
      {pot.members.length ? (
        <>
          <div className="mt-6 border-t border-pot-border pt-5"><WeightDonut pot={pot} /></div>
          <div className="mt-6">
            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_4rem_4rem] gap-x-3 pb-1 text-sm text-pot-muted sm:grid-cols-[minmax(0,1fr)_6rem_4.5rem_4.5rem_4.5rem]">
              <span>Token</span><span className="text-right">Market cap</span><span className="text-right">Weight</span><span className="text-right">7d</span><span className="hidden text-right sm:block">14d</span>
            </div>
            <ul>
              {pot.members.map((t, i) => <TokenRow key={t.id} token={t} weight={weights[i]} openUp={pot.members.length > 6 && i >= pot.members.length - 4} />)}
            </ul>
            <p className="mt-2 text-xs text-pot-muted">Hover or tap a token for its market data.</p>
          </div>
        </>
      ) : null}
      <p className="mt-5 text-xs text-pot-muted">{ATTRIBUTION}. {GARDEN_DISCLAIMER}</p>
    </section>
  )
}

export function Legend({ seasons = false, species = null, stage = 4 }: { seasons?: boolean; /** Draw the legend with this Pot's flower. */ species?: ArtSpecies | null; stage?: 1 | 2 | 3 | 4 | 5 | 6 }) {
  return (
    <section className="mt-10 grid gap-6 md:grid-cols-2 [&>*]:min-w-0">
      <div className="rounded-2xl border border-pot-border bg-pot-card p-5">
        <h3 className="font-semibold text-pot-ink">Size = how big the Pot is</h3>
        <div className="mt-3 grid grid-cols-6 items-end gap-1">
          {STAGES.map(s => (
            <div key={s.id} className="flex min-w-0 flex-col items-center text-center">
              <Plant stage={s.id} condition="healthy" species={species} alt={s.name} size="fill" className="max-w-[48px]" />
              <span className="mt-1 text-[10px] leading-tight text-pot-ink sm:text-[11px]">{s.name}</span>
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
            <li key={c} className="flex items-center gap-3"><Plant stage={stage} condition={c} species={species} alt="" size="xs" className="!w-9" /><Badge condition={c} /><span className="text-pot-muted">{CONDITION_COPY[c].rule}</span></li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-pot-muted">Checked in this order; the first match wins. Changes are weighted by market cap, with no token above {RULES.tokenWeightCap * 100}% of its Pot, and use price change over the window (constant supply).</p>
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
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-pot-muted">
        <span className={`rounded-full border px-2 py-0.5 ${garden.mode === 'live' ? 'border-pot-green/60 text-pot-green' : 'border-pot-amber/60 text-pot-amber'}`}>
          {garden.mode === 'live' ? 'Live CoinGecko data' : 'Recorded CoinGecko snapshot'}
        </span>
        <span>Updated {utc(garden.observedAt)}</span>
      </div>

      {garden.climate ? <SeasonHero climate={garden.climate} observedAt={garden.observedAt} /> : null}
      {garden.climate ? <SectorStrip climate={garden.climate} pots={pots} /> : null}

      {garden.note.length ? (
        <p className="mb-6 rounded-2xl border border-pot-border bg-pot-card p-4 text-sm text-pot-ink"><span className="font-semibold">This week: </span>{garden.note.join(' ')}</p>
      ) : null}

      <div className="grid grid-cols-2 items-stretch gap-3 lg:grid-cols-4">
        {pots.map((p, i) => <PotCard key={p.id} pot={p} index={i} season={garden.climate?.sectors[p.id]?.season ?? null} />)}
      </div>
      <p className="mt-3 text-xs text-pot-muted">Open a Pot for its tokens, weights and history. {GARDEN_DISCLAIMER}</p>

      <HybridRow pots={garden.hybrid ?? []} />

      {t ? (
        <section className="mt-6 flex flex-col items-center gap-6 rounded-2xl border border-pot-border bg-pot-card p-5 md:flex-row">
          <Sprite path={TREASURY_ART} alt="A tree of coins in a pot: SOL treasuries" />
          <div className="flex-1 text-sm">
            <div className="flex items-center gap-2"><h2 className="text-lg font-semibold text-pot-ink">{t.name}</h2><Badge condition={t.condition} /></div>
            <p className="text-pot-muted">{t.blurb}</p>
            <p className="mt-2 text-pot-ink">{t.holdingsSol.toLocaleString('en-US', { maximumFractionDigits: 0 })} SOL held by {t.companies} public companies, worth {usdCompact(t.valueUsd)}. {t.reason}</p>
            {t.top.length ? <p className="mt-2 text-pot-muted">Largest: {t.top.map(c => `${c.name} (${c.holdingsSol.toLocaleString('en-US', { maximumFractionDigits: 0 })} SOL)`).join(', ')}.</p> : null}
          </div>
        </section>
      ) : null}

      <Legend seasons={!!garden.climate} />

      {garden.warnings.length ? <ul className="mt-6 list-disc pl-5 text-xs text-pot-muted">{garden.warnings.map(w => <li key={w}>{w}</li>)}</ul> : null}

      <p className="mt-8 text-xs text-pot-muted">
        {ATTRIBUTION}{' '}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="underline">(CoinGecko API)</a>.
        Pots, stages and conditions are computed by PotBot from that data. {GARDEN_DISCLAIMER}
      </p>
    </div>
  )
}
