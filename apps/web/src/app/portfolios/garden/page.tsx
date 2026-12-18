import { absoluteUrl } from '@/lib/hosts'
import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/PageHeader'
import { PortfolioTabs } from '@/components/pot-index/PortfolioTabs'
import { SolanaGarden } from '@/components/garden/SolanaGarden'
import { getGarden } from '@/lib/garden/garden.server'
import type { GardenSnapshot } from '@/lib/garden/types'

export const metadata: Metadata = {
  title: 'Solana Garden',
  description: 'Every Solana narrative is a Pot, drawn as a plant. Size shows its market cap, condition shows its momentum. Built on CoinGecko data.',
  alternates: { canonical: absoluteUrl('/portfolios/garden') },
}

export const revalidate = 900

export default async function GardenPage() {
  let garden: GardenSnapshot | null = null
  let error: string | null = null
  try {
    garden = await getGarden()
  } catch (e) {
    error = e instanceof Error ? e.message : 'Garden is unavailable right now'
  }
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <PortfolioTabs active="garden" />
      <PageHeader
        eyebrow="POTfolios · Solana Garden"
        title="Which Solana narratives are blooming?"
        lede="Every Solana sector is a Pot of its top tokens, drawn as a plant: size is market cap, condition is what it did lately. The table says why."
      />
      <p className="-mt-4 mb-6 text-sm text-pot-muted">
        Built for the CoinGecko × Superteam Long Tail hackathon.{' '}
        <Link href="/long-tail#garden" className="text-pot-accent underline">How every plant is decided</Link>
      </p>
      <SolanaGarden garden={garden} error={error} />
    </div>
  )
}
