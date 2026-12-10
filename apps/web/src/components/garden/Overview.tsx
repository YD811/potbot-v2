import Link from 'next/link'
import { RULES, type Condition } from '@/lib/garden/config'
import { potInsight } from '@/lib/garden/insight'
import { speciesForSector } from '@/lib/garden/garden-art'
import type { GardenClimate, GardenPot, HybridPot } from '@/lib/garden/types'
import { HYBRID_SPECIES } from '@/lib/garden/garden-art'
import { hybridInsight } from './Hybrid'
import { Plant } from './Plant'
import { SeasonChip } from './Climate'

const signed = (v: number | null | undefined) => (v === null || v === undefined ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

const STATE: Record<Condition, { label: string; dot: string }> = {
  rising: { label: 'Blooming', dot: '#5E8F3A' },
  healthy: { label: 'Healthy', dot: '#9A8F7E' },
  frozen: { label: 'Frozen', dot: '#4C8FC4' },
  wilting: { label: 'Wilting', dot: '#D2603A' },
}

/** Heat for a % change: green up, terracotta down, stronger with size, capped at ±25%. Same in both themes. */
function heat(v: number | null | undefined): React.CSSProperties | undefined {
  if (v === null || v === undefined) return undefined
  const a = Math.min(Math.abs(v) / 0.25, 1) * 0.34 + 0.04
  return { backgroundColor: v >= 0 ? `rgba(94, 143, 58, ${a})` : `rgba(210, 96, 58, ${a})` }
}

const VS = { ahead: '↑ ahead', with: '→ with', behind: '↓ behind' } as const

/** Section links under the season: the page is long, these get you to the part you want. */
export function GardenSections({ treasury }: { treasury: boolean }) {
  const links: [string, string][] = [['#climate', 'Weather'], ['#overview', 'Overview'], ['#garden', 'Garden'], ...(treasury ? [['#treasury', 'SOL treasuries'] as [string, string]] : []), ['#rules', 'How it works']]
  return (
    <nav aria-label="Garden sections" className="sticky top-16 z-20 -mx-4 mb-4 overflow-x-auto bg-pot-dark/90 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-full sm:px-2">
      <ul className="flex gap-1.5 whitespace-nowrap">
        {links.map(([href, label]) => (
          <li key={href}>
            <a href={href} className="inline-flex min-h-[36px] items-center rounded-full border border-pot-border px-3 text-sm text-pot-ink transition hover:border-pot-accent/60">{label}</a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/**
 * Every sector on one screen: state, 7 and 30 days, how it did against Solana, and the token behind
 * the move. Sorted by the 7-day change, strongest first.
 */
export function GardenOverview({ pots, hybrid = [], climate }: { pots: GardenPot[]; hybrid?: HybridPot[]; climate: GardenClimate | null }) {
  const rows = pots
    .filter(p => p.status === 'ok')
    .map(p => ({ pot: p, c: climate?.sectors[p.id] ?? null, insight: potInsight(p) }))
    .sort((a, b) => (b.pot.change7d ?? -Infinity) - (a.pot.change7d ?? -Infinity))
  if (!rows.length) return null
  const solana = climate?.solana
  return (
    <section id="overview" className="scroll-mt-24" aria-labelledby="overview-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="overview-title" className="text-xl font-semibold text-pot-ink">Sectors this week</h2>
        {solana ? <span className="text-sm tabular-nums text-pot-muted">Solana as a whole: 7d {signed(solana.momentum7d)} · 30d {signed(solana.trend30d)}</span> : null}
      </div>
      <div className="mt-3 overflow-hidden rounded-2xl border border-pot-border bg-pot-card">
        <table className="w-full text-sm">
          <thead className="hidden md:table-header-group">
            <tr className="border-b border-pot-border text-left text-pot-muted">
              <th scope="col" className="py-2 pl-4 pr-2 font-normal">Sector</th>
              <th scope="col" className="px-2 py-2 font-normal">State</th>
              <th scope="col" className="px-2 py-2 text-right font-normal">7d</th>
              <th scope="col" className="px-2 py-2 text-right font-normal">30d</th>
              <th scope="col" className="px-2 py-2 font-normal">vs Solana</th>
              <th scope="col" className="py-2 pl-2 pr-4 font-normal">Why: the token behind the move</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ pot, c, insight }) => (
              <tr key={pot.id} className="border-t border-pot-border first:border-t-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto_auto] max-md:items-center max-md:gap-x-2 max-md:px-3 max-md:py-2.5">
                <th scope="row" className="py-1.5 pl-4 pr-2 text-left font-normal max-md:p-0">
                  <Link href={`/portfolios/garden/${pot.id}`} className="flex min-h-[40px] items-center gap-2 hover:underline">
                    <span className="w-7 shrink-0"><Plant stage={pot.stage} condition={pot.condition} species={speciesForSector(pot.id)} alt="" size="fill" /></span>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: pot.color }} aria-hidden />
                    <span className="truncate font-semibold text-pot-ink">{pot.name}</span>
                  </Link>
                </th>
                <td className="whitespace-nowrap px-2 py-1.5 max-md:hidden">
                  <span className="inline-flex items-center gap-1.5 text-pot-ink"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: STATE[pot.condition].dot }} aria-hidden />{STATE[pot.condition].label}</span>
                  {c?.season ? <span className="ml-2 hidden lg:inline"><SeasonChip season={c.season} /></span> : null}
                </td>
                <td className="px-2 py-1.5 text-right font-mono font-medium tabular-nums text-pot-ink max-md:rounded-md max-md:px-2 max-md:py-1" style={heat(pot.change7d)}>
                  <span className="md:hidden text-pot-muted">7d </span>{signed(pot.change7d)}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-pot-ink max-md:rounded-md max-md:px-2 max-md:py-1" style={heat(c?.trend30d)}>
                  <span className="md:hidden text-pot-muted">30d </span>{signed(c?.trend30d)}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-pot-muted max-md:hidden">{c?.vsSolana ? VS[c.vsSolana] : 'n/a'}</td>
                <td className="py-1.5 pl-2 pr-4 text-pot-ink max-md:col-span-3 max-md:p-0 max-md:pt-1 max-md:text-pot-muted">{insight.text}</td>
              </tr>
            ))}
            {hybrid.filter(h => h.status === 'ok').map(h => (
              <tr key={`h-${h.id}`} className="border-t border-pot-border max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto_auto] max-md:items-center max-md:gap-x-2 max-md:px-3 max-md:py-2.5">
                <th scope="row" className="py-1.5 pl-4 pr-2 text-left font-normal max-md:p-0">
                  <Link href={`/portfolios/garden/hybrid/${h.id}`} className="flex min-h-[40px] items-center gap-2 hover:underline">
                    <span className="w-7 shrink-0"><Plant stage={h.stage} condition={h.condition} species={HYBRID_SPECIES[h.id] ?? null} alt="" size="fill" /></span>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: h.color }} aria-hidden />
                    <span className="truncate font-semibold text-pot-ink">{h.name}</span>
                    <span className="hidden shrink-0 rounded-full border border-pot-border px-1.5 text-xs text-pot-muted lg:inline">stocks + tokens</span>
                  </Link>
                </th>
                <td className="whitespace-nowrap px-2 py-1.5 max-md:hidden">
                  <span className="inline-flex items-center gap-1.5 text-pot-ink"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: STATE[h.condition].dot }} aria-hidden />{STATE[h.condition].label}</span>
                </td>
                <td className="px-2 py-1.5 text-right font-mono font-medium tabular-nums text-pot-ink max-md:rounded-md max-md:px-2 max-md:py-1" style={heat(h.change7d)}>
                  <span className="md:hidden text-pot-muted">7d </span>{signed(h.change7d)}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-pot-muted max-md:hidden">n/a</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-pot-muted max-md:hidden">n/a</td>
                <td className="py-1.5 pl-2 pr-4 text-pot-ink max-md:col-span-3 max-md:p-0 max-md:pt-1 max-md:text-pot-muted">{hybridInsight(h)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-pot-muted">
        Changes are market-cap weighted, no token above {RULES.tokenWeightCap * 100}%. “Moved it most” = weight × 7-day change. Blooming: +{RULES.risingAt7d * 100}% or more in 7 days; wilting: {RULES.wiltingAt7d * 100}% or worse.
      </p>
    </section>
  )
}
