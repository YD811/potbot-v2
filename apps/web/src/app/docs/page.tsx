import Link from 'next/link'
import type { Metadata } from 'next'
import { PageHeader } from '@/components/PageHeader'
import { DocsNav, type DocsSection } from '@/components/docs/DocsNav'
import { HowAPotWorks } from '@/components/pot-index/HowAPotWorks'
import { FeeCalculator } from '@/components/pot-index/FeeCalculator'
import { BagVsPotfolio } from '@/components/bag/BagVsPotfolio'
import { ATTRIBUTION, GARDEN_DISCLAIMER } from '@/lib/garden/config'

export const metadata: Metadata = {
  title: 'Docs',
  description: 'What PotBot is, how a POTfolio works, BAG, the Solana Garden, the roadmap, the risks, and a short litepaper.',
  alternates: { canonical: '/docs' },
}

const GH = 'https://github.com/YD811/potbot-v2/blob/main'

const SECTIONS: DocsSection[] = [
  { id: 'what', label: 'Overview' },
  { id: 'potfolio', label: 'How a POTfolio works' },
  { id: 'bag', label: 'BAG' },
  { id: 'garden', label: 'Garden' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'risks', label: 'Risks & disclaimers' },
  { id: 'litepaper', label: 'Litepaper' },
  { id: 'reference', label: 'Reference' },
]

const ROADMAP: { state: 'Live' | 'Devnet' | 'Next'; t: string; b: string }[] = [
  { state: 'Live', t: 'BAG on mainnet', b: 'Bitcoin, Anthropic and gold in one buy through Jupiter, straight into your wallet. Unaudited beta with a limit per buy. BAG holds nothing: it only routes swaps.' },
  { state: 'Devnet', t: 'POTfolio v2', b: 'Create a basket, deposit, hold one token, exit to the assets or to USDC. Deposits are in USDC only. Runs on test tokens.' },
  { state: 'Devnet', t: 'CoinGecko PriceFeed oracle', b: 'CoinGecko prices written on-chain, so a basket can hold long-tail Solana tokens. Used by the Garden POTfolios.' },
  { state: 'Next', t: 'External audit, then mainnet', b: 'One full audit of the POTfolio program before it takes a real deposit. Then one capped flagship POTfolio, then invited creators.' },
  { state: 'Next', t: 'Tokenized stocks via Token-2022', b: 'Baskets that mix crypto with tokenized stocks. The v2 program already lists Token-2022 assets on devnet.' },
  { state: 'Next', t: 'AI autopilot', b: 'Rules written in plain words that act on your basket only inside on-chain limits.' },
]

const NEED: { t: string; b: string }[] = [
  { t: 'An external audit', b: 'Before the POTfolio program takes a real deposit.' },
  { t: 'Engineers', b: 'A technical co-founder who owns the program, and a Solana engineer next to them.' },
  { t: 'Launch liquidity', b: 'Seed capital for the first flagship POTfolio and its trading pool.' },
  { t: 'Price data', b: 'Reliable on-chain prices for tokenized stocks, gold and other real-world assets.' },
  { t: 'Partners', b: 'Wallets, bots and apps that list POTfolios, and creators who launch the first baskets.' },
]

const REFERENCE: { t: string; b: string; href: string }[] = [
  { t: 'Overview', b: 'What a POTfolio is, who does what, and what no one can do.', href: `${GH}/docs/potfolio/overview.md` },
  { t: 'Fees and economics', b: 'Every fee, where it goes, and the planned mainnet pricing.', href: `${GH}/docs/potfolio/fees-and-economics.md` },
  { t: 'Program reference', b: 'Every instruction of pot_index, its accounts and checks.', href: `${GH}/docs/potfolio/program.md` },
  { t: 'Keepers', b: 'How rebalancing works, the bounds the program enforces, how to run one.', href: `${GH}/docs/potfolio/keepers.md` },
  { t: 'Security', b: 'Reviews so far, every finding and its status, the checklist before mainnet.', href: '/security' },
  { t: 'Technical decisions', b: 'Choices that are not obvious from the code, with the reason and the cost.', href: `${GH}/docs/potfolio/decisions.md` },
  { t: 'Solana Garden', b: 'How every plant is decided, the CoinGecko calls behind it.', href: `${GH}/docs/long-tail/garden.md` },
  { t: 'What changed in v2', b: 'POTfolio v1.2 next to v2.', href: '/changelog' },
  { t: 'FAQ', b: 'Short answers to the questions people ask first.', href: '/faq' },
  { t: 'Source code', b: 'Program, SDK and app on GitHub under MIT.', href: 'https://github.com/YD811/potbot-v2' },
]

function ItemLink({ href, children, className }: { href: string; children: React.ReactNode; className: string }) {
  return href.startsWith('http') ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
  ) : (
    <Link href={href} className={className}>{children}</Link>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-16 scroll-mt-36 lg:scroll-mt-28">
      <h2 className="mb-4 font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">{title}</h2>
      <div className="space-y-4 text-base leading-relaxed text-pot-muted">{children}</div>
    </section>
  )
}

function Point({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-pot-border bg-pot-card p-5">
      <h3 className="font-semibold text-white">{title}</h3>
      <p className="mt-1 text-base leading-relaxed text-pot-muted">{children}</p>
    </div>
  )
}

function Num({ children }: { children: React.ReactNode }) {
  return <span className="font-mono tabular-nums text-white">{children}</span>
}

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <PageHeader
        eyebrow="Docs"
        title="How PotBot works"
        lede="One index token for a basket of tokenized assets on Solana. What it is, how it works, where it stands, and what can go wrong."
        className="!mb-6"
      />
      <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12">
        <DocsNav sections={SECTIONS} />
        <div className="min-w-0 max-w-3xl [&>section:first-child]:mt-8 lg:[&>section:first-child]:mt-0">

      <Section id="what" title="What is PotBot">
        <p>
          PotBot turns a basket of tokenized assets on Solana into one index token. A basket is called a POTfolio. You deposit, the program
          mints the basket&apos;s token to your wallet, and that token is your share of every asset inside. Send the token and you send the share.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Point title="Hold">Pick a POTfolio, deposit with one approval, exit any time for the assets or for USDC.</Point>
          <Point title="Create">Pick the assets and the weights. Weights lock at creation. You never hold anyone else&apos;s money.</Point>
          <Point title="Build">The program and the SDK are open source. Anyone can read a basket, run a keeper or list POTfolios in an app.</Point>
        </div>
        <BagVsPotfolio />
      </Section>

      <Section id="potfolio" title="How a POTfolio works">
        <HowAPotWorks compact />
        <div className="grid gap-3 sm:grid-cols-2">
          <Point title="Deposit">
            Deposits are in USDC only, with one approval. The program values the basket at current prices, mints your tokens at that value, then buys the
            basket leg by leg with your cash. On devnet this is test USDC.
          </Point>
          <Point title="Mint">
            The index token supply is the only record of ownership. Your share is your tokens divided by total supply. It is a real token
            with a name, symbol and logo, so it shows up in wallets and explorers.
          </Point>
          <Point title="Exit any time">
            Redeem for your share of every asset in kind: this needs no price, no keeper and no permission, and it cannot be paused. Or
            exit to USDC: the assets are sold in the same transaction and the program checks you received at least a minimum.
          </Point>
          <Point title="No withdraw instruction">
            The Pot is an address owned by the program, with no private key. The program can mint, redeem and let keepers swap inside
            limits. Only a holder&apos;s own redemption moves assets out: not the creator, not PotBot, not an admin.
          </Point>
          <Point title="Oracle">
            Deposits and exits to cash need a fresh price for every asset. On devnet, prices come from CoinGecko and are written on-chain by
            PotBot&apos;s PriceFeed oracle at the start of the same transaction. Stale prices are refused. Redeeming for assets needs no price.
          </Point>
          <Point title="Keepers">
            A keeper is a bot that turns USDC in the Pot into the target assets and keeps the basket near its weights. Anyone can run one.
            Every keeper trade goes toward the target only, is capped at <Num>25%</Num> of the Pot, and reverts if it delivers less than the price allows.
          </Point>
        </div>
        <h3 className="pt-2 font-display text-xl font-semibold text-white">Fees on devnet</h3>
        <p>
          Entry <Num>0.30%</Num> (40% to the creator, 40% to the referrer, 20% to the protocol). Exit <Num>0.50%</Num>, which stays in the Pot
          for the holders who remain, plus <Num>0.10%</Num> when you redeem for USDC. No management fee and no performance fee.
          Planned mainnet pricing: <Num>0.5%</Num> in, <Num>0.5%</Num> on each rebalance, <Num>0.5%</Num> out.
        </p>
        <FeeCalculator />
      </Section>

      <Section id="bag" title="BAG">
        <p>
          BAG is the first live product, on Solana mainnet: Bitcoin, Anthropic and gold in one buy. It routes swaps through Jupiter and the
          assets land directly in your wallet. BAG holds nothing, so there is no token for the basket and nothing to redeem: you already own the assets.
        </p>
        <p>It is an unaudited beta with a limit per buy.</p>
        <div className="flex flex-wrap gap-3">
          <Link href="/bag" className="btn-primary">Open BAG</Link>
          <Link href="/bag#rules" className="btn-secondary">BAG Points rules</Link>
        </div>
      </Section>

      <Section id="garden" title="Garden">
        <p>
          The Solana Garden shows every Solana narrative (memes, AI, DePIN and others) as a Pot of its top tokens, drawn as a plant. The size of
          the plant is the market cap of the Pot. Its condition (rising, healthy, frozen, wilting) is what that market cap did lately.
        </p>
        <p>
          Each narrative also exists as a POTfolio on devnet, so it can be held as one token. Those baskets hold test tokens priced by the
          CoinGecko PriceFeed oracle. A token whose price cannot be confirmed by a second source is left out of the basket.
        </p>
        <p className="text-sm">{ATTRIBUTION}. {GARDEN_DISCLAIMER}</p>
        <div className="flex flex-wrap gap-3">
          <Link href="/portfolios/garden" className="btn-primary">Open the Garden</Link>
          <Link href="/long-tail" className="btn-secondary">How every plant is decided</Link>
        </div>
      </Section>

      <Section id="roadmap" title="Roadmap">
        <p>Where each part stands today, and what comes next. Nothing below is a promise of a date.</p>
        <ol className="grid gap-3 sm:grid-cols-2">
          {ROADMAP.map((r) => (
            <li key={r.t} className="rounded-3xl border border-pot-border bg-pot-card p-5">
              <span className={`rounded-full border px-2.5 py-0.5 font-mono text-xs uppercase tracking-[0.12em] ${r.state === 'Live' ? 'border-pot-green text-pot-green' : r.state === 'Devnet' ? 'border-pot-accent text-pot-accent' : 'border-pot-border text-pot-muted'}`}>{r.state}</span>
              <h3 className="mt-3 font-semibold text-white">{r.t}</h3>
              <p className="mt-1 text-base leading-relaxed text-pot-muted">{r.b}</p>
            </li>
          ))}
        </ol>
        <h3 id="need" className="scroll-mt-28 pt-2 font-display text-xl font-semibold text-white">What it takes to reach mainnet</h3>
        <ul className="grid gap-2 sm:grid-cols-2">
          {NEED.map((n) => (
            <li key={n.t} className="rounded-2xl border border-pot-border bg-pot-card px-4 py-3">
              <span className="font-semibold text-white">{n.t}.</span> {n.b}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <Link href="/changelog" className="btn-secondary">What changed in v2</Link>
          <Link href="/status" className="btn-secondary">What is live</Link>
          <Link href="/careers" className="btn-secondary">Join the team</Link>
        </div>
      </Section>

      <Section id="risks" title="Risks and disclaimers">
        <ul className="list-disc space-y-2 pl-5">
          <li><span className="text-white">POTfolios are on devnet.</span> They run on test tokens with no value. The POTfolio program has not had an external audit and does not take real deposits.</li>
          <li><span className="text-white">BAG is an unaudited beta</span> on mainnet, with a limit per buy. It routes swaps and holds nothing.</li>
          <li><span className="text-white">Not investment advice.</span> Nothing on this site is a recommendation about any asset. Garden conditions and sizes describe past market data, not the future.</li>
          <li><span className="text-white">No yield is promised.</span> A basket follows the prices of what is inside it. You can lose some or all of what you put in.</li>
          <li><span className="text-white">Prices can be wrong or late.</span> The devnet oracle is run by PotBot with one key. The program limits the damage (stale and jumping prices are refused) but does not remove this trust. Redeeming for the assets never depends on a price.</li>
          <li><span className="text-white">Tokenized stocks keep issuer powers.</span> An issuer can pause, freeze or move a tokenized stock. A basket shows these flags, it does not remove them.</li>
          <li><span className="text-white">Jurisdictions.</span> Use of PotBot is restricted in some places. See the <Link href="/faq" className="underline">FAQ</Link>.</li>
        </ul>
      </Section>

      <Section id="litepaper" title="Litepaper">
        <div className="space-y-5 rounded-3xl border border-pot-border bg-pot-card p-6 sm:p-8">
          <div>
            <h3 className="font-display text-lg font-semibold text-white">Problem</h3>
            <p className="mt-1">
              Holding a theme on-chain means buying and tracking many tokens one by one. Yield vaults that bundle assets hand back a receipt
              and a withdrawal queue. More and more assets are tokenized on Solana (crypto, stocks, gold), but there is no simple, open way to hold a
              basket of them as one liquid token that anyone can create and anyone can exit.
            </p>
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-white">Product</h3>
            <p className="mt-1">
              A POTfolio is a basket with fixed weights and one index token. Depositing mints the token at the basket&apos;s current value.
              Holding the token is holding the basket. Exiting burns the token for the assets or for USDC, in the same transaction.
              BAG is the simpler first step, live on mainnet: one buy that puts the assets straight into your wallet. The Solana Garden is the
              analytics layer: it shows which narratives are growing, and each one can become a basket.
            </p>
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-white">Architecture</h3>
            <p className="mt-1">
              One Solana program, <span className="font-mono text-white">pot_index</span>. Each Pot is a program-derived address that owns one token account per asset
              plus one for USDC. The program has no withdraw instruction: assets leave only through a holder&apos;s own redemption. Rebalancing is
              done by permissionless keepers, and every keeper trade is checked on-chain: toward the target weight only, capped per trade,
              inside the price band, reverted on under-delivery. v2 can hold classic SPL and Token-2022 assets, with every mint extension
              checked against an allowlist at listing.
            </p>
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-white">Oracle trust model</h3>
            <p className="mt-1">
              Pricing is the one place a basket depends on data from outside the chain. On devnet the PriceFeed oracle works like this:
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Each asset has a PriceFeed account. Only the oracle authority, one key set by the program admin, can write it.</li>
              <li>The price comes from CoinGecko. Before signing, it is compared with Jupiter; more than <Num>3%</Num> apart and nothing is written.</li>
              <li>The program refuses a stale price and an update that moves the price more than <Num>15%</Num> at once.</li>
              <li>The price is written at the start of the transaction that uses it, so a deposit never runs on an old price.</li>
              <li>Redeeming for the assets needs no price, so a broken oracle cannot lock holders in.</li>
              <li>The mainnet build has this oracle switched off. Mainnet pricing is decided with the audit.</li>
            </ul>
            <p className="mt-2">What you trust today: that the oracle key is not misused, within the limits above. That is acceptable for test tokens and not for real money.</p>
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-white">Roadmap</h3>
            <p className="mt-1">
              Live: BAG on mainnet. On devnet: POTfolio v2 with the CoinGecko PriceFeed oracle and the Garden baskets. Next: an external audit,
              then mainnet with one capped flagship POTfolio; tokenized stocks through Token-2022; an AI autopilot that acts only inside on-chain limits.
            </p>
          </div>
          <p className="text-sm">{ATTRIBUTION}. Not investment advice. No yield is promised.</p>
        </div>
      </Section>

      <Section id="reference" title="Reference">
        <div className="grid gap-3 sm:grid-cols-2">
          {REFERENCE.map((it) => (
            <ItemLink key={it.t} href={it.href} className="block rounded-2xl border border-pot-border bg-pot-card p-5 transition duration-200 ease-pot hover:-translate-y-0.5 hover:border-pot-muted/60">
              <p className="text-[17px] font-semibold text-white">{it.t}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-pot-muted">{it.b}</p>
            </ItemLink>
          ))}
        </div>
      </Section>

      <section className="mt-16 rounded-[28px] bg-pot-accent p-8 text-[#1A120C] sm:p-10">
        <h2 className="font-display text-3xl font-semibold leading-tight">Questions the docs do not answer?</h2>
        <p className="mt-3 max-w-[34em] text-base">Ask in public on X. Every answer becomes a docs page.</p>
        <a href="https://x.com/PotBot_sol" target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex rounded-full border border-current px-5 py-2.5 text-sm font-semibold transition hover:bg-[#1A120C]/10">Ask @PotBot_sol</a>
      </section>
        </div>
      </div>
    </div>
  )
}
