'use client'

import { useParams } from 'next/navigation'
import { PotfolioView } from '@/components/pot-index/PotfolioView'

export default function PotPage() {
  const params = useParams<{ mint: string }>()
  return <PotfolioView mint={params.mint} />
}
