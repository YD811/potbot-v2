import { ATTRIBUTION, SEASON_COPY, SEASON_DISCLAIMER, SEASON_NAME, SEASON_RULES, type Season } from '@/lib/garden/config'
import type { GardenClimate, GardenPot } from '@/lib/garden/types'
import { utc } from '@/components/long-tail/format'
import { SEASON_SIGNAL, SIGNAL_ART } from '@/lib/garden/garden-art'
import { Sprite } from './Plant'

/** Card tint per season: subtle, the same in light and dark theme. */
export const SEASON_TINT: Record<Season, string> = {
  summer: 'rgba(233, 180, 58, 0.11)',
  autumn: 'rgba(214, 120, 48, 0.11)',
  winter: 'rgba(110, 146, 186, 0.12)',
  spring: 'rgba(92, 170, 98, 0.11)',
}

/** Stronger tint for the bed a plant stands on: fades out downwards. */
const SEASON_BED: Record<Season, string> = { summer: 'rgba(233, 180, 58, 0.26)', autumn: 'rgba(214, 120, 48, 0.24)', winter: 'rgba(110, 146, 186, 0.28)', spring: 'rgba(92, 170, 98, 0.24)' }
export function seasonBed(season: Season | null | undefined): React.CSSProperties | undefined {
  return season ? { backgroundImage: `linear-gradient(180deg, ${SEASON_BED[season]} 0%, transparent 92%)` } : undefined
}

const SEASON_INK: Record<Season, string> = { summer: '#C98F12', autumn: '#C2622A', winter: '#5C86B4', spring: '#3F9750' }

const signed = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

export function seasonTint(season: Season | null | undefined): React.CSSProperties | undefined {
  return season ? { backgroundImage: `linear-gradient(${SEASON_TINT[season]}, ${SEASON_TINT[season]})` } : undefined
}

/** Season mark: sun, falling leaf, snowflake, sprout. Inline SVG, coloured by the season. */
export function SeasonIcon({ season, className = 'h-4 w-4' }: { season: Season; className?: string }) {
  const c = SEASON_INK[season]
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={SEASON_NAME[season]}>
      {season === 'summer' ? (
        <>
          <circle cx="12" cy="12" r="4.2" fill={c} fillOpacity="0.25" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map(a => <line key={a} x1="12" y1="2.6" x2="12" y2="5" transform={`rotate(${a} 12 12)`} />)}
        </>
      ) : season === 'autumn' ? (
        <>
          <path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14" fill={c} fillOpacity="0.25" />
          <path d="M5 19l9-9" />
        </>
      ) : season === 'winter' ? (
        <>
          {[0, 60, 120].map(a => (
            <g key={a} transform={`rotate(${a} 12 12)`}>
              <line x1="12" y1="3" x2="12" y2="21" />
              <path d="M9.6 5.2L12 7.4l2.4-2.2M9.6 18.8L12 16.6l2.4 2.2" />
            </g>
          ))}
        </>
      ) : (
        <>
          <path d="M12 21v-9" />
          <path d="M12 13c0-4-3-6-7-6 0 4 3 6 7 6z" fill={c} fillOpacity="0.25" />
          <path d="M12 11c0-3.4 2.6-5.4 6.4-5.4 0 3.6-2.6 5.4-6.4 5.4z" fill={c} fillOpacity="0.25" />
        </>
      )}
    </svg>
  )
}

export function SeasonChip({ season }: { season: Season | null }) {
  if (!season) return <span className="rounded-full border border-pot-border px-2 py-0.5 text-sm text-pot-muted">no data</span>
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-sm text-pot-ink" style={{ borderColor: SEASON_INK[season], backgroundColor: SEASON_TINT[season] }}>
      <SeasonIcon season={season} className="h-3 w-3" />
      {SEASON_NAME[season]}
    </span>
  )
}

const sentimentLabel = (s: string) => (s ? s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : '')

/** Fear & Greed 0–100 as a thermometer: cold blue on the left, warm on the right, one marker. */
function FearGreed({ value, sentiment }: { value: number; sentiment: string }) {
  const v = Math.min(100, Math.max(0, value))
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm text-pot-muted">
        <span>Whole crypto market · Fear &amp; Greed by CoinGecko</span>
        <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-pot-ink">{Math.round(v)}<span className="ml-1 font-normal text-pot-muted">{sentimentLabel(sentiment)}</span></span>
      </div>
      <div className="relative mt-2 h-2.5 rounded-full" style={{ background: 'linear-gradient(90deg, #5C86B4 0%, #9DB3C8 30%, #D9C89A 50%, #E0A458 72%, #D2603A 100%)' }} role="img" aria-label={`Fear and Greed index ${Math.round(v)} of 100, ${sentimentLabel(sentiment)}`}>
        <span className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-pot-ink bg-pot-card" style={{ left: `${v}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-sm text-pot-muted"><span>0 fear</span><span>100 greed</span></div>
    </div>
  )
}

/** Top of the garden: the season of Solana, then the whole market for context. */
export function SeasonHero({ climate, observedAt }: { climate: GardenClimate; observedAt: string }) {
  const s = climate.solana
  const m = climate.market
  return (
    <section className="mb-6 rounded-3xl border border-pot-border bg-pot-card p-5 sm:p-7" style={seasonTint(s.season)} aria-label="Solana season">
      <div className="flex flex-col gap-6 md:flex-row md:items-center">
        <div className="flex items-center gap-4 md:w-[46%]">
          <Sprite path={SIGNAL_ART[SEASON_SIGNAL[s.season]]} alt={`${SEASON_NAME[s.season]}: a plant in ${SEASON_SIGNAL[s.season]}`} size="sm" className="sm:!w-28" />
          <div>
            <h2 className="font-display text-2xl font-semibold leading-tight text-pot-ink sm:text-3xl">Solana season: {SEASON_NAME[s.season]}</h2>
            <p className="mt-1 text-sm text-pot-muted">{SEASON_COPY[s.season]}.</p>
          </div>
        </div>
        <div className="flex-1 space-y-4">
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-sm text-pot-muted">{SEASON_RULES.trendDays} days</dt><dd className="font-semibold tabular-nums text-pot-ink">{signed(s.trend30d)}</dd></div>
            <div><dt className="text-sm text-pot-muted">{SEASON_RULES.momentumDays} days</dt><dd className="font-semibold tabular-nums text-pot-ink">{signed(s.momentum7d)}</dd></div>
            <div><dt className="text-sm text-pot-muted">Up this week</dt><dd className="font-semibold tabular-nums text-pot-ink">{s.breadth.up} of {s.breadth.total} <span className="font-normal text-pot-muted">tokens</span></dd></div>
          </dl>
          {m.fearGreed ? <FearGreed value={m.fearGreed.value} sentiment={m.fearGreed.sentiment} /> : null}
          <p className="flex flex-wrap items-center gap-2 text-sm text-pot-ink">
            <span>Whole crypto market:</span>
            {m.season ? (
              <>
                <SeasonChip season={m.season} />
                <span className="text-sm text-pot-muted">{SEASON_RULES.trendDays}d {signed(m.trend30d)} · {SEASON_RULES.momentumDays}d {signed(m.momentum7d)}</span>
              </>
            ) : (
              <span className="text-pot-muted">no history</span>
            )}
          </p>
        </div>
      </div>
      <p className="mt-5 text-sm text-pot-muted">{SEASON_DISCLAIMER} Updated {utc(observedAt)} · {ATTRIBUTION}</p>
    </section>
  )
}

const ORDER = { ahead: 0, with: 1, behind: 2 } as const
const VS: Record<'ahead' | 'with' | 'behind', { arrow: string; text: string }> = {
  ahead: { arrow: '↑', text: 'ahead of Solana' },
  with: { arrow: '→', text: 'with Solana' },
  behind: { arrow: '↓', text: 'behind Solana' },
}

export const vsSolanaText = (v: 'ahead' | 'with' | 'behind' | null) => (v ? VS[v].text : null)

/** One tile per sector, strongest against Solana first. A tile jumps to that Pot's card. */
export function SectorStrip({ climate, pots }: { climate: GardenClimate; pots: GardenPot[] }) {
  const rows = pots
    .map(p => ({ pot: p, c: climate.sectors[p.id] }))
    .filter((r): r is { pot: GardenPot; c: GardenClimate['sectors'][string] } => !!r.c && r.c.season !== null)
    .sort((a, b) => ORDER[a.c.vsSolana ?? 'with'] - ORDER[b.c.vsSolana ?? 'with'] || (b.c.momentum7d ?? 0) - (a.c.momentum7d ?? 0))
  if (!rows.length) return null
  return (
    <nav aria-label="Sectors by season" className="-mx-4 mb-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex gap-2 sm:grid sm:grid-cols-4 lg:grid-cols-7">
        {rows.map(({ pot, c }) => (
          <li key={pot.id} className="w-36 shrink-0 sm:w-auto">
            <a href={`#pot-${pot.id}`} className="block min-h-[44px] rounded-2xl border border-pot-border bg-pot-card p-3 transition hover:border-pot-accent/60" style={seasonTint(c.season)}>
              <span className="flex items-center gap-1.5 text-sm font-semibold text-pot-ink">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: pot.color }} aria-hidden />
                <span className="truncate">{pot.name}</span>
              </span>
              <span className="mt-1.5 block"><SeasonChip season={c.season} /></span>
              <span className="mt-1.5 block text-sm tabular-nums text-pot-muted">{SEASON_RULES.momentumDays}d {signed(c.momentum7d)} · {SEASON_RULES.trendDays}d {signed(c.trend30d)}</span>
              {c.vsSolana ? <span className="mt-0.5 block text-sm text-pot-ink"><span aria-hidden>{VS[c.vsSolana].arrow}</span> {VS[c.vsSolana].text}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** The four season rules, with thresholds read from SEASON_RULES. */
export function SeasonLegend() {
  const turn = `${SEASON_RULES.momentumTurn * 100}%`
  const rows: { season: Season; month: string; week: string }[] = [
    { season: 'summer', month: `up or flat over ${SEASON_RULES.trendDays} days`, week: `not down ${turn} or more over ${SEASON_RULES.momentumDays} days` },
    { season: 'autumn', month: `up or flat over ${SEASON_RULES.trendDays} days`, week: `down ${turn} or more over ${SEASON_RULES.momentumDays} days` },
    { season: 'winter', month: `down over ${SEASON_RULES.trendDays} days`, week: `not up ${turn} or more over ${SEASON_RULES.momentumDays} days` },
    { season: 'spring', month: `down over ${SEASON_RULES.trendDays} days`, week: `up ${turn} or more over ${SEASON_RULES.momentumDays} days` },
  ]
  return (
    <div className="rounded-2xl border border-pot-border bg-pot-card p-5 md:col-span-2">
      <h3 className="font-semibold text-pot-ink">Season = the month against the week</h3>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="text-left text-sm text-pot-muted"><th className="pb-2 pr-3 font-normal">Season</th><th className="pb-2 pr-3 font-normal">The month</th><th className="pb-2 pr-3 font-normal">The week</th><th className="pb-2 font-normal">In words</th></tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.season} className="border-t border-pot-border">
                <td className="py-2 pr-3"><SeasonChip season={r.season} /></td>
                <td className="py-2 pr-3 text-pot-muted">{r.month}</td>
                <td className="py-2 pr-3 text-pot-muted">{r.week}</td>
                <td className="py-2 text-pot-ink">{SEASON_COPY[r.season]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-pot-muted">
        Changes are weighted by market cap, with no token above {SEASON_RULES.tokenWeightCap * 100}% of its group. Solana is every token in the garden, counted once.
        A sector is &quot;ahead of&quot; or &quot;behind&quot; Solana when its week differs by more than {SEASON_RULES.relStrengthBand * 100} points. {SEASON_DISCLAIMER}
      </p>
    </div>
  )
}
