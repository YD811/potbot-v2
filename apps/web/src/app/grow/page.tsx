import { absoluteUrl } from '@/lib/hosts'
import type { Metadata } from 'next'
import { PocketGardenApp } from '@/components/pocket-garden/PocketGardenApp'

export const metadata: Metadata = {
  title: 'Pocket Garden: grow a basket, one watering at a time',
  description: 'A personal investing tamagotchi on Solana. Plant a basket of assets, water it with small buys when you like, watch it grow with the days you show up, harvest any time. Data by CoinGecko API.',
  alternates: { canonical: absoluteUrl('/grow') },
}

export default function GrowPage() {
  return <PocketGardenApp />
}
