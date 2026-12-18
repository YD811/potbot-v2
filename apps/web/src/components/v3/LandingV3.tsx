'use client'

import Link from 'next/link'
import { appUrl } from '@/lib/hosts'
import { usePots, useAssetPrices, useAllPotStats } from '@/hooks/usePotIndex'
import { POT_INDEX_SETTINGS, isCuratedPot } from '@/lib/pot-index/registry'
import { PotCard } from '@/components/pot-index/PotCard'
import { PotCardSkeletonGrid } from '@/components/pot-index/PotCardSkeleton'
import { HowAPotWorks } from '@/components/pot-index/HowAPotWorks'
import { Reveal } from './Reveal'
import { PotSizeGuide } from '@/components/pot-index/PotSizeGuide'
import { FlagshipHeroCard } from './FlagshipHeroCard'
import { BagCard, useBagRecipes } from '@/components/bag/BagCard'
import { PotAnimation } from './PotAnimation'

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-accent">{children}</p>
}

function H2({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <h2 className={`font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-white sm:text-5xl ${className}`}>{children}</h2>
}


const NEEDS = [
  { t: 'External audit', b: 'One full audit of the final program before real money.' },
  { t: 'Engineers', b: 'A founding Solana engineer to own the program. See careers.' },
  { t: 'Launch liquidity', b: 'Seed for the first flagship POTfolio and its pool.' },
  { t: 'Partners', b: 'Wallets, bots and creators who launch the first baskets.' },
]

const STATUS = [
  { t: 'Built', s: 'done' },
  { t: 'Devnet', s: 'done' },
  { t: 'Audit', s: 'now' },
  { t: 'Mainnet', s: 'next' },
] as const



export function LandingV3() {
  const pots = usePots()
  const prices = useAssetPrices()
  const stats = useAllPotStats(pots.data)
  const flagship = POT_INDEX_SETTINGS.flagship
  const bagRows = (useBagRecipes().data?.rows ?? []).slice(0, 2)
  const live = (pots.data ?? []).filter(isCuratedPot)
    .sort((a, b) => Number(b.indexMint.toBase58() === flagship) - Number(a.indexMint.toBase58() === flagship))
    .slice(0, 3)

  return (
    <div className="-mt-6 sm:-mt-8">
      {/* Hero */}
      <section className="grid grid-cols-[minmax(0,1fr)] items-center gap-14 pb-16 pt-10 sm:pt-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)] lg:gap-12 lg:pb-20">
        <div>
          <h1 className="font-display text-[44px] font-semibold leading-[1.02] tracking-[-0.03em] text-white sm:text-6xl lg:text-7xl">
            <span className="v3-line"><span>Your portfolio.</span></span>
            <span className="v3-line"><span className="italic text-pot-accent" style={{ animationDelay: '90ms' }}><span className="v3-sheen">One token.</span></span></span>
          </h1>
          <p className="v3-rise mt-6 max-w-[34em] text-lg text-pot-muted sm:text-xl" style={{ animationDelay: '220ms' }}>
            Tokens, tokenized stocks and gold in one basket on Solana. One token to hold, send or cash out whenever you want.
          </p>
          <div className="v3-rise mt-8 flex flex-wrap gap-3" style={{ animationDelay: '320ms' }}>
            <Link href={appUrl('/portfolios')} className="btn-primary px-7 py-3 text-base">Explore POTfolios</Link>
            <Link href={appUrl('/portfolios/new')} className="btn-secondary px-7 py-3 text-base">Build your own</Link>
          </div>
        </div>
        <div className="pt-10 lg:pt-0">
          <FlagshipHeroCard />
        </div>
      </section>

      {/* What a Pot is */}
      <section className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 pb-20 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
        <Reveal><PotAnimation /></Reveal>
        <Reveal delay={100}>
          <Eyebrow>What a POTfolio is</Eyebrow>
          <H2 className="mt-3">Assets in. <i className="italic text-pot-accent">One token out.</i></H2>
          <p className="mt-5 max-w-[36em] text-lg text-pot-muted">
            A POTfolio is a basket that lives onchain. You put in USDC, it buys the assets and keeps them inside. You get one token that mirrors the whole basket. Hold it, send it, or cash it out for USDC or for the assets.
          </p>
        </Reveal>
      </section>

      {/* How it works */}
      <section className="pb-20">
        <Reveal className="mb-8 text-center">
          <H2>How it works</H2>
        </Reveal>
        <Reveal delay={80}><HowAPotWorks compact /></Reveal>
      </section>

      {/* Live now */}
      <section className="pb-20">
        <Reveal className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <H2>Examples.</H2>
            <p className="mt-2 max-w-[36em] text-sm text-pot-muted">BAGs are live on mainnet. POTfolios are the one-token version, shown here as a devnet demo.</p>
          </div>
          <Link href={appUrl('/portfolios')} className="btn-secondary px-5 py-2 text-sm">See all baskets</Link>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {bagRows.map((b, i) => (
            <Reveal key={`bag-${b.slug}`} delay={i * 80}><BagCard bag={b} /></Reveal>
          ))}
          {pots.isLoading && <PotCardSkeletonGrid count={2} />}
          {live.slice(0, Math.max(1, 3 - bagRows.length)).map((p, i) => (
            <Reveal key={p.address.toBase58()} delay={i * 80}>
              <PotCard pot={p} prices={prices.data ?? {}} list={stats.data?.[p.address.toBase58()]} />
            </Reveal>
          ))}
        </div>
      </section>

      <section className="pb-20">
        <Reveal><PotSizeGuide /></Reveal>
      </section>

      {/* Creators / Holders */}
      <section className="grid grid-cols-[minmax(0,1fr)] gap-4 pb-20 lg:grid-cols-2">
        <Reveal className="rounded-[28px] bg-pot-accent p-8 text-[#1A120C] sm:p-10">
          <p className="font-mono text-xs uppercase tracking-[0.14em] opacity-80">For creators</p>
          <h3 className="mt-3 font-display text-3xl font-semibold leading-tight">Turn your thesis into a token.</h3>
          <p className="mt-3 max-w-[30em] text-base opacity-90">Pick the assets, set the weights, share the link. Earn on every deposit. You never hold anyone&apos;s money.</p>
          <Link href={appUrl('/portfolios/new')} className="mt-6 inline-flex rounded-full border border-current px-5 py-2.5 text-sm font-semibold transition hover:bg-[#1A120C]/10">Build a POTfolio</Link>
        </Reveal>
        <Reveal delay={80} className="rounded-[28px] p-8 sm:p-10" style={{ background: 'var(--pot-ink)', color: 'var(--pot-bg)' }}>
          <p className="font-mono text-xs uppercase tracking-[0.14em] opacity-70">For holders</p>
          <h3 className="mt-3 font-display text-3xl font-semibold leading-tight">Back an idea. Not copy trading.</h3>
          <p className="mt-3 max-w-[30em] text-base opacity-80">Nobody copies anyone&apos;s trades. Everyone pools into the same basket and holds the same token at the same price.</p>
          <Link href={appUrl('/portfolios')} className="mt-6 inline-flex rounded-full border border-current px-5 py-2.5 text-sm font-semibold transition hover:opacity-80">Explore POTfolios</Link>
        </Reveal>
      </section>

      {/* Where we are / what we need */}
      <section className="mb-20 overflow-hidden rounded-[32px] border border-pot-border bg-pot-card">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 p-6 sm:p-10 lg:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]">
          <Reveal>
            <Eyebrow>Where we are</Eyebrow>
            <H2 className="mt-3">Built. Now we go <i className="italic text-pot-accent">to mainnet.</i></H2>
            <p className="mt-4 max-w-[30em] text-base text-pot-muted">
              The program works end to end on devnet. What we need next: an external audit, a lead Solana engineer and a guarded mainnet launch.
            </p>
            <ol className="mt-8 flex items-center gap-0">
              {STATUS.map((st, i) => (
                <li key={st.t} className="flex flex-1 items-center last:flex-none">
                  <div className="flex flex-col items-center gap-2">
                    <span className={`h-3 w-3 rounded-full ${st.s === 'done' ? 'bg-pot-accent' : st.s === 'now' ? 'v3-live-dot bg-pot-green' : 'border border-pot-muted/60'}`} />
                    <span className={`font-mono text-[10px] uppercase tracking-[0.12em] ${st.s === 'next' ? 'text-pot-muted' : 'text-white'}`}>{st.t}</span>
                  </div>
                  {i < STATUS.length - 1 && <span className={`mx-1 mb-6 h-px flex-1 ${st.s === 'done' ? 'bg-pot-accent' : 'bg-pot-border'}`} />}
                </li>
              ))}
            </ol>
          </Reveal>
          <div>
            <Reveal><p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-muted">What we need</p></Reveal>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {NEEDS.map((n, i) => (
                <Reveal key={n.t} delay={i * 60} className="rounded-2xl border border-pot-border p-5" style={{ background: 'var(--pot-bg)' }}>
                  <p className="font-semibold text-white">{n.t}</p>
                  <p className="mt-1 text-sm leading-relaxed text-pot-muted">{n.b}</p>
                </Reveal>
              ))}
            </div>
            <Reveal delay={100} className="mt-6 rounded-2xl border border-pot-accent/50 bg-pot-accent/10 p-5">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-accent">For investors</p>
              <p className="mt-2 font-semibold text-white">Open to angel checks ahead of the pre-seed.</p>
              <p className="mt-1 text-sm text-pot-muted">Write to yd@potbot.fun for the deck, the numbers and the terms. Nothing on this page is an offer of securities.</p>
            </Reveal>
            <Reveal delay={120} className="mt-6 flex flex-wrap gap-3">
              <a href="mailto:yd@potbot.fun?subject=PotBot%20pre-seed" className="btn-primary px-5 py-2.5 text-sm">Investors: yd@potbot.fun</a>
              <a href="https://x.com/PotBot_sol" target="_blank" rel="noopener noreferrer" className="btn-secondary px-5 py-2.5 text-sm">DM us on X</a>
              <Link href="/careers" className="btn-secondary px-5 py-2.5 text-sm">Join the team</Link>
              <Link href="/docs#need" className="px-2 py-2.5 text-sm font-semibold text-white underline-offset-4 hover:underline">Full roadmap</Link>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Vision */}
      <Reveal as="section" className="pb-24 pt-4 text-center">
        <h2 className="mx-auto max-w-[22em] font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-white sm:text-4xl">
          Tokens, stocks and real-world assets, <i className="italic text-pot-accent">in one token.</i> Anything that gets tokenized fits in a POTfolio.
        </h2>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href={appUrl('/portfolios')} className="btn-primary px-7 py-3 text-base">Explore POTfolios</Link>
          <Link href="/signup" className="btn-secondary px-7 py-3 text-base">POTfolio waitlist</Link>
        </div>
      </Reveal>
    </div>
  )
}
