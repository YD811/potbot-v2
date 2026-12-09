'use client'

import Link from 'next/link'
import { Suspense } from 'react'
import { PotfolioView } from '@/components/pot-index/PotfolioView'

/** Buy or redeem a Garden Pot right next to its analytics: the POTfolio trade card, embedded. */
export function BuyPanel({ mint, note }: { mint: string; note: string }) {
  return (
    <aside id="buy" className="scroll-mt-24 space-y-3 xl:sticky xl:top-24 xl:self-start" aria-label="Buy this Pot as one token">
      <Suspense fallback={<div className="rounded-3xl border border-pot-border bg-pot-card p-6 text-sm text-pot-muted">Loading.</div>}>
        <PotfolioView mint={mint} embed />
      </Suspense>
      <p className="px-1 text-sm text-pot-muted">
        {note}{' '}
        <Link href={`/portfolios/${mint}`} className="text-pot-accent underline">Full POTfolio page</Link>
      </p>
    </aside>
  )
}
