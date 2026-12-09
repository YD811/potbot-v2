import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/PageHeader'
import { PortfolioTabs } from '@/components/pot-index/PortfolioTabs'
import { SolanaGarden } from '@/components/garden/SolanaGarden'
import { GardenHero } from '@/components/garden/Plant'
import { heroForSeason } from '@/lib/garden/garden-art'
import { getGarden } from '@/lib/garden/garden.server'
import type { GardenSnapshot } from '@/lib/garden/types'

export const metadata: Metadata = {
  title: 'Solana Garden',
  description: 'Every Solana narrative is a Pot, drawn as a plant. Size shows its market cap, condition shows its momentum. Built on CoinGecko data.',
  alternates: { canonical: '/portfolios/garden' },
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
        eyebrow="Portfolios · Solana Garden"
        title="Which Solana narratives are blooming?"
        lede="Every narrative is a Pot of its top Solana tokens, drawn as a plant. The bigger the plant, the bigger the market cap. Its condition shows what that market cap did lately."
      />
      <p className="-mt-4 mb-6 text-sm text-pot-muted">
        Built for the CoinGecko × Superteam Long Tail hackathon.{' '}
        <Link href="/long-tail#garden" className="text-pot-accent underline">How every plant is decided</Link>
      </p>
      <GardenHero path={heroForSeason(garden?.climate?.solana.season)} alt="Pots on a wooden shelf: the plants of the Solana Garden" priority wide className="mb-6" />
      <SolanaGarden garden={garden} error={error} />
    </div>
  )
}
