import type { Metadata } from 'next'
import Link from 'next/link'
import { Reveal } from '@/components/v3/Reveal'

export const metadata: Metadata = {
  title: 'What changed: POTfolio v2',
  description: 'POTfolio v1.2 (October 2026) next to v2 (December 2026): exit to SOL, tokenized stocks on Token-2022, claims for blocked assets.',
}

const V1 = 'https://explorer.solana.com/address/7bULMGNu443EVE48Cmfp42rvAaW2CJbKLv8fsPZBSRsV?cluster=devnet'
const V2 = 'https://explorer.solana.com/address/GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK?cluster=devnet'
const V2_TX = 'https://explorer.solana.com/tx/4Bnz5QZwc2R6oQ5rCG19efqbMYKdYaiEWrRUtdsUEBFVPd7KAJwGxWreSTnmVraagJFr4zUSUzh4mm12uuKpAgc1?cluster=devnet'

const ROWS: { k: string; before: string; after: string }[] = [
  { k: 'Deployed', before: 'Oct 12, 2026, devnet', after: 'Dec 8, 2026, devnet, new address' },
  { k: 'Instructions', before: '18', after: '23 (two of them devnet-only)' },
  { k: 'Tests', before: '46', after: '56, on the mainnet and the devnet build' },
  { k: 'Prices on devnet', before: 'Pyth Hermes (now needs a paid key)', after: 'Our devnet oracle: CoinGecko and Jupiter, posted onchain before each transaction' },
  { k: 'Prices on mainnet', before: 'Pyth', after: 'Pyth; the devnet oracle is compiled out of the mainnet build' },
  { k: 'Enter with', before: 'USDC', after: 'USDC' },
  { k: 'Exit to', before: 'The assets themselves, or USDC', after: 'The assets, USDC, or SOL' },
  { k: 'Exit to SOL', before: 'Not possible', after: 'Two routes: a minimum checked by the program against Pyth, or via USDC' },
  { k: 'Assets a basket can hold', before: 'Classic SPL tokens without a freeze authority', after: 'Classic SPL and Token-2022, including tokenized stocks (xStocks)' },
  { k: 'Stock splits and dividends', before: 'Not handled', after: 'Scaled UI amount read into the NAV, so a split does not change the value' },
  { k: 'Paused or frozen asset', before: 'Exit fails', after: 'Exit pays the rest now and keeps a claim for the blocked asset, paid later' },
  { k: 'Who can take funds', before: 'No one: no withdraw instruction', after: 'Still no one: no withdraw instruction' },
]

const CHANGES = [
  { k: 'Dec 8', t: 'Exit straight into SOL', b: 'New exit_asset_open and exit_asset_close. The holder sets a minimum in SOL; the program prices the basket with Pyth, refuses anything below the minimum, and takes the 0.10% fee in SOL. Or the holder exits to USDC and swaps, whichever route is better.' },
  { k: 'Dec 8', t: 'Tokenized stocks', b: 'Baskets can hold Token-2022 assets. Listing checks every mint extension against an allowlist (metadata, scaled UI amount, pausable, permanent delegate, a transfer hook only while it is switched off). Anything else is refused.' },
  { k: 'Dec 8', t: 'Claims for blocked assets', b: 'If a stock issuer pauses its token or freezes an account, an exit still goes through: the holder gets everything else, and a claim account records the blocked part. claim_leg pays it once the asset moves again.' },
  { k: 'Dec 9', t: 'Devnet prices without a paid key', b: 'Pyth now charges for its price service. On devnet the program reads its own price accounts, written from CoinGecko and Jupiter right before each transaction, with the same freshness and confidence checks as Pyth. The mainnet build does not contain this path.' },
  { k: 'Dec 8', t: 'Live on a new devnet address', b: 'v2 runs at GZFp…. v1.2 stays live at 7bUL…, so the build that was judged at Colosseum can still be checked.' },
]

const HONEST = [
  { t: 'Devnet only', b: 'Test tokens, no real money. Mainnet comes after an external audit.' },
  { t: 'Stock issuers keep powers', b: 'A tokenized stock can be paused, frozen or moved by its issuer. v2 lists these assets with flags and shows them, it does not remove that power.' },
  { t: 'Upgradeable program', b: 'One key can still upgrade the program on devnet. A multisig with a timelock comes before mainnet.' },
]

export default function ChangelogPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
      <header>
        <p className="v3-rise font-mono text-xs uppercase tracking-[0.14em] text-pot-accent">What changed</p>
        <h1 className="mt-3 font-display text-[44px] font-semibold leading-[1.02] tracking-[-0.03em] text-white sm:text-6xl">
          <span className="v3-line"><span>POTfolio v1.2 to</span></span>
          <span className="v3-line"><span className="italic text-pot-accent" style={{ animationDelay: '90ms' }}>v2.</span></span>
        </h1>
        <p className="v3-rise mt-6 max-w-[36em] text-lg text-pot-muted sm:text-xl" style={{ animationDelay: '200ms' }}>
          What the program could do at Colosseum in October, and what it does now. Same codebase, new address.
        </p>
        <div className="v3-rise mt-6 flex flex-wrap gap-3 text-sm" style={{ animationDelay: '260ms' }}>
          <a href={V2} target="_blank" rel="noopener noreferrer" className="rounded-full bg-pot-accent px-4 py-2 font-semibold text-[#0C1220]">v2 on Explorer</a>
          <a href={V2_TX} target="_blank" rel="noopener noreferrer" className="rounded-full border border-pot-border px-4 py-2 text-white hover:border-pot-muted/60">v2 deploy transaction</a>
          <a href={V1} target="_blank" rel="noopener noreferrer" className="rounded-full border border-pot-border px-4 py-2 text-white hover:border-pot-muted/60">v1.2 on Explorer</a>
        </div>
      </header>

      <section className="mt-14">
        <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] text-white">Side by side</h2>
        <Reveal className="mt-6 overflow-x-auto rounded-3xl border border-pot-border bg-pot-card">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead>
              <tr className="border-b border-pot-border font-mono text-xs uppercase tracking-[0.12em] text-pot-muted">
                <th className="px-5 py-4 font-normal" />
                <th className="px-5 py-4 font-normal">v1.2 · October</th>
                <th className="px-5 py-4 font-normal text-pot-accent">v2 · December</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.k} className="border-b border-pot-border last:border-0 align-top">
                  <th scope="row" className="px-5 py-4 font-medium text-white">{r.k}</th>
                  <td className="px-5 py-4 text-pot-muted">{r.before}</td>
                  <td className="px-5 py-4 text-white">{r.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Reveal>
      </section>

      <section className="mt-16">
        <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] text-white">Shipped since December 1</h2>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {CHANGES.map((f, i) => (
            <Reveal key={f.t} delay={(i % 2) * 70} className="rounded-3xl border border-pot-border bg-pot-card p-6">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-pot-muted">{f.k}</p>
              <h3 className="mt-2 font-display text-xl font-semibold text-white">{f.t}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-pot-muted">{f.b}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="mt-16">
        <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] text-white">What has not changed</h2>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {HONEST.map((f, i) => (
            <Reveal key={f.t} delay={i * 70} className="rounded-3xl border border-pot-border bg-pot-card p-6">
              <h3 className="font-display text-xl font-semibold text-white">{f.t}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-pot-muted">{f.b}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <Reveal as="section" className="mt-20 rounded-[28px] p-8 sm:p-10" style={{ background: 'var(--pot-ink)', color: 'var(--pot-bg)' }}>
        <h2 className="font-display text-3xl font-semibold leading-tight">Try it on devnet.</h2>
        <p className="mt-3 max-w-[34em] text-base opacity-80">Build a basket, deposit test USDC, exit to the assets, USDC or SOL.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/portfolios/new" className="inline-flex rounded-full border border-current px-5 py-2.5 text-sm font-semibold transition hover:opacity-80">Build a POTfolio</Link>
          <Link href="/portfolios" className="inline-flex rounded-full border border-current px-5 py-2.5 text-sm font-semibold transition hover:opacity-80">All POTfolios</Link>
          <a href="https://github.com/YD811/potbot-v2/tree/main/packages/pot-index" target="_blank" rel="noopener noreferrer" className="inline-flex rounded-full border border-current px-5 py-2.5 text-sm font-semibold transition hover:opacity-80">Source</a>
        </div>
      </Reveal>
    </div>
  )
}
