import type { Metadata } from 'next'
import { PageHeader } from '@/components/PageHeader'
import { PortfolioLab } from '@/components/long-tail/PortfolioLab'

export const metadata: Metadata = {
  title: 'Portfolio Lab · PotBot',
  description: 'Build a basket of Solana tokens from mint addresses, compare pools with CoinGecko onchain data, and see how weights change concentration. Simulation only.',
}

export default function LabPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <PageHeader
        eyebrow="Long Tail Engine · Portfolio Lab"
        title="Size a basket of long-tail Solana tokens"
        lede="Paste mint addresses, compare their pools, set a budget and weights. See the exact split, the concentration and how each position compares with real pool reserves before anything goes into a POTFolio."
      />
      <PortfolioLab />
    </div>
  )
}
