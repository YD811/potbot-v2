import Link from 'next/link'

const TABS = [
  { id: 'all', label: 'All', href: '/portfolios' },
  { id: 'garden', label: 'Garden', href: '/portfolios/garden' },
  { id: 'bag', label: 'BAG', href: '/bag' },
] as const

/** Portfolios has three views: every basket, the Solana Garden of narrative Pots, and BAG (live on mainnet). */
export function PortfolioTabs({ active }: { active: 'all' | 'garden' | 'bag' }) {
  return (
    <nav aria-label="Portfolio views" className="mb-8 flex gap-1 border-b border-pot-border">
      {TABS.map(t => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === active ? 'page' : undefined}
          className={`-mb-px border-b-2 px-4 py-2.5 text-base font-medium transition ${t.id === active ? 'border-pot-accent text-pot-ink' : 'border-transparent text-pot-muted hover:text-pot-ink'}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
