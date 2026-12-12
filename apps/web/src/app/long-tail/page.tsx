import type { Metadata } from 'next'
import { SHOW_AUTOPILOT, SHOW_POCKET_GARDEN } from '@/lib/features'
import Link from 'next/link'
import { ATTRIBUTION, GARDEN_DISCLAIMER, POTS, RULES, SEASON_RULES, STAGES, type Condition } from '@/lib/garden/config'
import { POT_INDEX_SETTINGS } from '@/lib/pot-index/registry'
import { getGarden } from '@/lib/garden/garden.server'
import { usdCompact, utc } from '@/components/long-tail/format'

const floor = (v: number) => (v >= 1e9 ? `$${v / 1e9}B` : v >= 1e6 ? `$${v / 1e6}M` : `$${v / 1e3}K`)
import { GardenHero, Plant } from '@/components/garden/Plant'
import { HERO_ART, heroForSeason, speciesForSector } from '@/lib/garden/garden-art'

export const metadata: Metadata = {
  title: 'Long Tail: PotBot on CoinGecko data',
  description: 'What PotBot built for the CoinGecko × Superteam Long Tail hackathon: Solana narratives as living plants and an on-chain price feed, both driven by CoinGecko data.',
  alternates: { canonical: '/long-tail' },
}

export const revalidate = 900

const CONDITIONS: { id: Condition; name: string; rule: string; means: string }[] = [
  { id: 'rising', name: 'Rising fast', rule: `Pot market cap +${RULES.risingAt7d * 100}% or more in 7 days`, means: 'Money is flowing into this narrative right now.' },
  { id: 'healthy', name: 'Healthy', rule: 'None of the other rules match', means: 'Normal life: moving, but not dramatically.' },
  { id: 'frozen', name: 'Frozen', rule: `Pot market cap moved less than ±${RULES.frozenBand14d * 100}% in 14 days`, means: 'It grew to this size and stopped. Nobody is adding, nobody is leaving.' },
  { id: 'wilting', name: 'Wilting', rule: `Pot market cap ${RULES.wiltingAt7d * 100}% or worse in 7 days`, means: 'Money is leaving. Checked first, so a crash is always visible.' },
]

const CALLS: { endpoint: string; drives: string }[] = [
  { endpoint: '/coins/categories/list', drives: 'Finds the CoinGecko category behind each narrative Pot.' },
  { endpoint: '/coins/markets?category=solana-ecosystem (top 1,000, 7d sparkline, 7d, 14d and 30d change)', drives: 'Market cap, volume, 7d, 14d and 30d change and the daily series for every Solana token.' },
  { endpoint: '/coins/markets?category=<narrative>', drives: 'Which tokens belong to each Pot.' },
  { endpoint: '/coins/markets?category=stablecoins', drives: 'Stablecoins are removed from every Pot, so a dollar never looks like growth.' },
  { endpoint: '/coins/list?include_platform=true', drives: 'Keeps only Solana-native tokens: CoinGecko must list Solana as the primary platform.' },
  { endpoint: '/companies/public_treasury/solana', drives: 'The Treasury Pot: SOL held by public companies.' },
  { endpoint: '/global and /global/market_cap_chart (31 days)', drives: 'Climate: Fear & Greed and the season of the whole crypto market. Seasons of Solana and of each sector come from the 30d and 7d change of the market rows above.' },
  { endpoint: '/simple/price and Onchain /simple/networks/solana/token_price/{mints}', drives: 'The PotBot price oracle: every POTfolio deposit, exit and rebalance is priced from CoinGecko, written onchain in the same transaction.' },
  { endpoint: '/coins/markets?ids=<legs> (7d, 30d change) and /coins/{id}/market_chart', drives: 'Weather and analytics on every POTfolio, Autopilot checks before each run, Pocket Garden growth.' },
  { endpoint: 'Onchain /networks/solana/tokens/multi/{mints}', drives: 'Hybrid Pots: a tokenized stock joins only with real Solana DEX liquidity and volume.' },
]

type Demo = { id: string; title: string; what: string; href: string; cta: string }


function demos(): Demo[] {
  const oraclePot = POT_INDEX_SETTINGS.gardenPots.ai ?? POT_INDEX_SETTINGS.flagship
  const list: Demo[] = [
    {
      id: 'garden',
      title: 'Solana Garden',
      what: 'Every Solana narrative is a Pot of its top tokens, drawn as a plant. Size is market cap, condition is what the market cap did lately. Each narrative can also be held as one index token.',
      href: '/portfolios/garden',
      cta: 'Open demo',
    },
    {
      id: 'oracle',
      title: 'CoinGecko PriceFeed oracle',
      what: 'CoinGecko prices written on-chain for the POTfolio program, so a basket can hold long-tail Solana tokens that have no other price feed. Every price is checked against a second source before it is signed.',
      href: oraclePot ? `/portfolios/${oraclePot}` : '/portfolios',
      cta: 'Open demo',
    },
  ]
  if (SHOW_AUTOPILOT) list.push({ id: 'autopilot', title: 'Autopilot', what: 'Describe a rule in plain words and it runs on your POTfolio, using CoinGecko prices.', href: '/autopilot', cta: 'Open demo' })
  if (SHOW_POCKET_GARDEN) list.push({ id: 'pocket-garden', title: 'Pocket Garden', what: 'Plant a basket of assets, water it with small buys and watch it grow with the days you show up. Market data from CoinGecko.', href: '/grow', cta: 'Open demo' })
  return list
}

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-14">
      <h2 className="text-2xl font-semibold text-pot-ink">{title}</h2>
      <div className="mt-4 text-pot-muted">{children}</div>
    </section>
  )
}

export default async function LongTailPage() {
  const garden = await getGarden().catch(() => null)
  const live = garden?.pots.filter(p => p.status === 'ok') ?? []
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <p className="text-xs uppercase tracking-[0.2em] text-pot-accent">CoinGecko × Superteam · Long Tail · everything we built since Dec 1</p>
      <h1 className="mt-3 text-4xl font-semibold leading-tight text-pot-ink sm:text-5xl">PotBot: one index token for a basket of tokenized assets on Solana</h1>
      <p className="mt-4 max-w-3xl text-lg text-pot-muted">
        A PotBot basket (a POTfolio) holds several Solana tokens and mints one token for the whole basket. You buy one token, you hold the basket.
        For the Long Tail hackathon we built the parts that make this work for small, long-tail tokens, all on CoinGecko data: a way to read the market (Solana Garden),
        a price feed the program can trust (CoinGecko PriceFeed), an agent that buys on your own rule (Pot Autopilot) and a habit app (Pocket Garden).
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {demos().map(d => (
          <article key={d.id} className="garden-card flex flex-col rounded-2xl border border-pot-border bg-pot-card p-5">
            {d.id === 'garden' ? <GardenHero path={heroForSeason(garden?.climate?.solana.season)} alt="Pots on a wooden shelf: the plants of the Solana Garden" priority className="mb-4 !rounded-xl" /> : null}
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-semibold text-pot-ink">{d.title}</h2>
              <span className="rounded-full border border-pot-border px-2.5 py-0.5 text-xs text-pot-muted">devnet</span>
            </div>
            <p className="mt-2 flex-1 text-sm text-pot-muted">{d.what}</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <Link href={d.href} className="rounded-full bg-pot-accent px-4 py-2 text-sm font-semibold text-[#1A120C] transition hover:opacity-90">{d.cta}</Link>
              <span className="text-xs text-pot-muted">{ATTRIBUTION}</span>
            </div>
          </article>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <a href="#garden" className="text-pot-accent underline">How the Garden works</a>
        <a href="#oracle" className="text-pot-accent underline">How the oracle works</a>
        <a href="#autopilot" className="text-pot-accent underline">How Autopilot works</a>
        <a href="#pocket-garden" className="text-pot-accent underline">How Pocket Garden works</a>
        <a href="#next" className="text-pot-accent underline">What&apos;s next</a>
        <a href="https://github.com/YD811/potbot-v2/tree/main/docs/long-tail" target="_blank" rel="noreferrer" className="text-pot-accent underline">Docs on GitHub</a>
      </div>

      <h2 id="garden" className="mt-16 scroll-mt-28 text-3xl font-semibold text-pot-ink">Solana Garden: read a narrative&apos;s health in one glance</h2>
      <p className="mt-3 max-w-3xl text-pot-muted">
        The bigger the plant, the bigger the market cap. Frost, sparkles or wilting leaves show what that market cap did lately.
        No charts to read: if the plant looks sad, the narrative is.
      </p>
      <GardenHero path={heroForSeason(garden?.climate?.solana.season) === HERO_ART.base ? HERO_ART.conditions : HERO_ART.base} alt="Pots on a wooden shelf: plants of the Solana Garden in different sizes and conditions" wide className="mt-10" />

      {live.length ? (
        <Section title="Right now">
          <p>{garden?.mode === 'live' ? 'Live from CoinGecko' : 'Recorded CoinGecko snapshot'}, updated {garden ? utc(garden.observedAt) : ''}.</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {live.slice(0, 8).map(p => (
              <Link key={p.id} href={`/portfolios/garden/${p.id}`} className="flex flex-col items-center rounded-2xl border border-pot-border bg-pot-card p-3 transition hover:border-pot-accent/60">
                <Plant stage={p.stage} condition={p.condition} species={speciesForSector(p.id)} alt={`${p.name}: ${p.stageName}, ${p.condition}`} size="sm" />
                <span className="mt-1 text-sm font-semibold text-pot-ink">{p.name}</span>
                <span className="text-xs">{usdCompact(p.marketCapUsd)} · {p.change7d === null ? 'n/a' : `${p.change7d >= 0 ? '+' : ''}${(p.change7d * 100).toFixed(1)}%`} 7d</span>
              </Link>
            ))}
          </div>
          {garden?.note.length ? <p className="mt-4 text-pot-ink">{garden.note.join(' ')}</p> : null}
        </Section>
      ) : null}

      <Section title="The idea">
        <p>
          Crypto analytics is built for people who read charts. Most people don&apos;t. A plant is something everyone already understands:
          it grows, it blooms, it freezes, it wilts. Solana Garden maps real market data onto exactly those states, so anyone can see
          which Solana narratives are gaining money and which are losing it, and share it as one picture.
        </p>
        <p className="mt-3">
          It is also how PotBot shows its own product. A PotBot Pot (POTfolio) is a basket of Solana tokens held as one index token.
          The Garden draws narrative Pots the same way, so a user can see the health of a basket before putting money into it.
        </p>
      </Section>

      <Section title="How a plant is decided">
        <p>Only two things change, and each one is obvious.</p>
        <h3 className="mt-6 text-lg font-semibold text-pot-ink">1. Size = market cap of the Pot</h3>
        <div className="mt-3 overflow-x-auto">
          <div className="flex min-w-[640px] items-end justify-between gap-2">
            {STAGES.map(s => (
              <div key={s.id} className="flex flex-col items-center">
                <Plant stage={s.id} condition="healthy" alt={s.name} size="sm" />
                <span className="mt-1 text-sm font-semibold text-pot-ink">{s.name}</span>
                <span className="text-xs">{s.minUsd ? `${floor(s.minUsd)}+` : 'under $50M'}</span>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-3 text-sm">
          Hysteresis: a Pot grows to the next size only after {RULES.stageConfirmDays} days in a row above the threshold, and shrinks only after
          {' '}{RULES.stageConfirmDays} days in a row {RULES.stageDownBuffer * 100}% below its own floor. One noisy day never changes the plant.
        </p>

        <h3 className="mt-8 text-lg font-semibold text-pot-ink">2. Condition = what the market cap did lately</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {CONDITIONS.map(c => (
            <div key={c.id} className="flex items-center gap-4 rounded-2xl border border-pot-border bg-pot-card p-4">
              <Plant stage={4} condition={c.id} alt={c.name} size="sm" />
              <div>
                <div className="font-semibold text-pot-ink">{c.name}</div>
                <div className="text-sm text-pot-ink">{c.rule}</div>
                <div className="mt-1 text-sm">{c.means}</div>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm">Rules are checked in this order: wilting, rising fast, frozen, healthy. The first match wins.</p>

        <h3 className="mt-8 text-lg font-semibold text-pot-ink">Every picture in the Garden</h3>
        <p className="mt-1 text-sm">6 sizes × 4 conditions = 24 plants.</p>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-pot-border bg-pot-card p-4">
          <table className="min-w-[720px] text-xs">
            <thead>
              <tr>
                <th />
                {STAGES.map(s => <th key={s.id} className="px-1 pb-2 font-semibold text-pot-ink">{s.name}<div className="font-normal text-pot-muted">{s.minUsd ? `${floor(s.minUsd)}+` : '<$50M'}</div></th>)}
              </tr>
            </thead>
            <tbody>
              {CONDITIONS.map(c => (
                <tr key={c.id}>
                  <th className="pr-2 text-left font-semibold text-pot-ink">{c.name}</th>
                  {STAGES.map(s => <td key={s.id} className="px-1"><Plant stage={s.id} condition={c.id} alt={`${s.name}, ${c.name}`} size="sm" /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="The analytics behind it">
        <ul className="list-disc space-y-2 pl-5">
          <li><span className="text-pot-ink">Pots:</span> the top {RULES.membersPerPot} Solana-native tokens of each CoinGecko narrative category with market cap above {floor(RULES.minMarketCapUsd)} and 24h volume above {floor(RULES.minVolumeUsd)}.</li>
          <li><span className="text-pot-ink">One bed per token:</span> a token counts in one narrative only (narrow narratives first), so no market cap is counted twice.</li>
          <li><span className="text-pot-ink">Solana-native only:</span> bridged copies of other chains&apos; tokens are left out, so the Garden measures Solana, not Ethereum giants with a Solana address.</li>
          <li><span className="text-pot-ink">No single giant:</span> in the 7d and 14d change, no token weighs more than {RULES.tokenWeightCap * 100}% of its Pot.</li>
          <li><span className="text-pot-ink">Daily series:</span> each Pot&apos;s market cap for the last 7 days is rebuilt from the 7-day price sparkline of every member; the size rules run on it.</li>
          <li><span className="text-pot-ink">Seasons:</span> the month against the week. Up over {SEASON_RULES.trendDays} days is summer, or autumn once the week turns down {SEASON_RULES.momentumTurn * 100}% or more; down over {SEASON_RULES.trendDays} days is winter, or spring once the week turns up {SEASON_RULES.momentumTurn * 100}% or more. Shown for the whole market, for Solana and for each sector. A season describes past prices, it is not a forecast.</li>
          <li><span className="text-pot-ink">Weekly note:</span> one paragraph written only from these numbers: who leads, who is weakest, what froze or wilted.</li>
          <li><span className="text-pot-ink">Treasury Pot:</span> SOL held by public companies, sized by its USD value.</li>
        </ul>
        <h3 className="mt-6 text-lg font-semibold text-pot-ink">CoinGecko API calls</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              {CALLS.map(c => (
                <tr key={c.endpoint} className="border-t border-pot-border">
                  <td className="py-2 pr-4 font-mono text-xs text-pot-ink">{c.endpoint}</td>
                  <td className="py-2">{c.drives}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm">About 18 calls rebuild the whole Garden; the result is cached for 30 minutes. The API key stays on the server.</p>
      </Section>

      <Section title="How Solana is used">
        <ul className="list-disc space-y-2 pl-5">
          <li>Every Pot is built from Solana-native tokens, selected by CoinGecko&apos;s Solana ecosystem category and primary-platform data.</li>
          <li>The Treasury Pot tracks SOL held on public company balance sheets.</li>
          <li>Every deposit, exit and rebalance is priced by the PotBot oracle: CoinGecko prices written to an onchain account in the same transaction, checked against Jupiter.</li>
          <li>Pot Autopilot deposits through the program as a capped SPL delegate, one atomic transaction with a memo that carries the rule&apos;s hash.</li>
          <li>PotBot itself is a Solana program: a Pot (POTfolio) holds a basket of tokens and mints one index token for it.</li>
        </ul>
      </Section>

      <Section title="Built for Long Tail">
        <p>Built during the hackathon (December 2026):</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Solana Garden (<Link href="/portfolios/garden" className="underline">/portfolios/garden</Link>): narrative Pots, the size and condition engine, 24 new plant images, weekly note, Treasury Pot.</li>
          <li>CoinGecko PriceFeed oracle: an on-chain price account per token, written from CoinGecko, and seven narrative POTfolios on devnet that use it.</li>
          <li>Pot analytics (<Link href="/portfolios/Pot5Pibzjb8D87GJxvHVS3ASymb2CwbBkBySo4YuzTg#analytics" className="underline">example</Link>): each POTfolio&apos;s legs priced on CoinGecko market data, with weights, recent moves and price history.</li>
          <li>Hybrid POTfolios on devnet (HAI, HBTC, HRAILS, HALL): tokenized stocks and tokens in one index token, priced by the same oracle.</li>
          <li>Pot Autopilot + Copilot (<Link href="/autopilot" className="underline">/autopilot</Link>) and Pocket Garden (<Link href="/grow" className="underline">/grow</Link>), see below.</li>
          <li>A devnet keeper that buys the basket a few minutes after every deposit.</li>
          <li>Weather on every POTfolio (Rising, Healthy, Frozen, Wilting and a season) and a Dashboard where you water your POTfolios by hand or with Autopilot.</li>
          <li>This page, the API at <span className="font-mono text-xs">/api/garden</span> and the tests behind both.</li>
        </ul>
        <p className="mt-3">Already existed before December: PotBot&apos;s Solana program, POTfolios and BAG. The old Garden mode of potbot.fun is a separate, earlier feature; Solana Garden reuses only its visual style. What changed in the POTfolio program itself, v1.2 next to v2: <Link href="/changelog" className="underline">/changelog</Link>.</p>
      </Section>

      <Section id="oracle" title="CoinGecko PriceFeed oracle">
        <p>
          A basket can only hold a token the program can price. Long-tail Solana tokens have no on-chain price feed, so PotBot writes one:
          a PriceFeed account per token, filled from CoinGecko and read by the POTfolio program on every deposit, exit and rebalance.
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li><span className="text-pot-ink">Checked before it is signed:</span> each CoinGecko price is compared with a second source (Jupiter). More than 3% apart and nothing is written. One Gaming token was left out of its Pot for exactly this reason.</li>
          <li><span className="text-pot-ink">Guarded on-chain:</span> the program refuses a stale price and a price that jumps more than 15% in one update.</li>
          <li><span className="text-pot-ink">In the same transaction:</span> the price is written at the start of the deposit or exit that uses it.</li>
          <li><span className="text-pot-ink">Devnet only:</span> the mainnet build has this oracle switched off until the audit.</li>
        </ul>
        <p className="mt-3 text-sm">
          Try it: open a <Link href="/portfolios/garden" className="underline">Garden Pot</Link>, follow &quot;Hold this narrative as one token (devnet)&quot; and deposit test USDC.
        </p>
      </Section>

      <Section id="autopilot" title="Pot Autopilot: your rule, run by an agent">
        <p>You decide what to buy and when. The agent only does what the rule says, with money you allowed it to use, and writes down why.</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          <li><span className="text-pot-ink">Write a rule in plain words:</span> &quot;25 USDC into All-Weather every Monday, at most 100 a month, skip if it rose more than 20% in 7 days.&quot; The AI turns it into a strict rule and shows it back to you before anything happens.</li>
          <li><span className="text-pot-ink">Approve a limit:</span> one signature gives the agent wallet a USDC spending limit (an SPL delegate). It can never spend more, and Revoke takes it away in one click.</li>
          <li><span className="text-pot-ink">The agent runs on schedule:</span> every 5 minutes a job checks which rules are due, reads CoinGecko, and either buys (one transaction: your USDC into the POTfolio, the index token to your wallet, a memo with the rule) or skips with the reason.</li>
          <li><span className="text-pot-ink">Ask Copilot why:</span> it answers from the run log and CoinGecko data. It does not give financial advice and says so.</li>
        </ol>
        <p className="mt-3 text-sm">Open: <Link href="/autopilot" className="underline">/autopilot</Link> · Docs: <a href="https://github.com/YD811/potbot-v2/tree/main/docs/autopilot" target="_blank" rel="noreferrer" className="underline">docs/autopilot</a></p>
      </Section>

      <Section id="pocket-garden" title="Pocket Garden: an investing habit that grows">
        <ul className="list-disc space-y-2 pl-5">
          <li><span className="text-pot-ink">Plant:</span> pick a POTfolio as your seed.</li>
          <li><span className="text-pot-ink">Water:</span> each watering is a small USDC buy into that basket on Solana. One a day counts.</li>
          <li><span className="text-pot-ink">Grow:</span> the plant grows with the days you showed up (Planted, Rooted, Leafy, Budding, Flowering, Evergreen), never with the amount. Missed days cost nothing.</li>
          <li><span className="text-pot-ink">Harvest:</span> a normal exit to USDC. The plant&apos;s history is read from your on-chain deposits.</li>
        </ul>
        <p className="mt-3 text-sm">Open: <Link href="/grow" className="underline">/grow</Link> · Docs: <a href="https://github.com/YD811/potbot-v2/tree/main/docs/pocket-garden" target="_blank" rel="noreferrer" className="underline">docs/pocket-garden</a></p>
      </Section>

      <Section id="next" title="What&apos;s next">
        <ul className="list-disc space-y-2 pl-5">
          <li><span className="text-pot-ink">Audit:</span> an external audit of the POTfolio program, including the price feed.</li>
          <li><span className="text-pot-ink">Mainnet:</span> POTfolios open on mainnet after the audit.</li>
          <li><span className="text-pot-ink">Tokenized stocks:</span> baskets that mix crypto with tokenized stocks.</li>
        </ul>
        <p className="mt-3 text-sm">What already shipped: <Link href="/changelog" className="underline">changelog</Link>.</p>
      </Section>

      <Section title="Honest limits">
        <ul className="list-disc space-y-1 pl-5">
          <li>7d and 14d market cap change is taken from price change, assuming supply did not change in that window.</li>
          <li>Pots use today&apos;s members for the past week, so a token that just joined counts for the whole week.</li>
          <li>Narratives follow CoinGecko&apos;s categories; a narrative with fewer than {RULES.minMembers} qualifying tokens shows an empty pot.</li>
          <li>Analytics only. Nothing here is investment advice.</li>
        </ul>
      </Section>

      <p className="mt-14 border-t border-pot-border pt-6 text-xs text-pot-muted">
        {ATTRIBUTION} <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="underline">(CoinGecko API)</a>.
        {GARDEN_DISCLAIMER} Narratives tracked: {POTS.map(p => p.name).join(', ')}, plus SOL treasuries.
      </p>
    </div>
  )
}
