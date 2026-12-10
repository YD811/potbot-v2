'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'

const STORAGE_KEY = 'potbot-devnet-preview-v2' // read by the bootstrap script in layout.tsx too

/**
 * One dismissible line above the POTfolio pages. It is part of the server HTML, so it never
 * arrives late and pushes the page down. A dismissed banner is hidden before the first paint:
 * the bootstrap script in layout.tsx sets `data-devnet-dismissed` on <html>, and globals.css
 * hides `.devnet-banner` under it.
 */
export function OnboardingTutorial({ forceShow = false }: { forceShow?: boolean }) {
  const pathname = usePathname()
  const [dismissed, setDismissed] = useState(false)

  const onDevnetPage = ['/portfolios', '/autopilot', '/grow'].some((p) => pathname?.startsWith(p))
  if (dismissed || !(forceShow || onDevnetPage)) return null

  const dismiss = () => {
    try { localStorage.setItem(STORAGE_KEY, '1') } catch { /* ignore */ }
    document.documentElement.setAttribute('data-devnet-dismissed', '1')
    setDismissed(true)
  }

  return (
    <div className={`border-b border-pot-border bg-pot-card ${forceShow ? '' : 'devnet-banner'}`}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm text-pot-muted sm:px-6 lg:px-8">
        <span>
          <span className="font-semibold text-white">Devnet preview.</span> Everything you see runs on Solana devnet with test tokens. Mainnet opens after the external audit.
        </span>
        <span>
          <span className="font-semibold text-white">Switch your wallet to devnet:</span> Phantom: Settings → Developer Settings → Testnet Mode (Solana Devnet). Solflare: Settings → Network → Devnet.
        </span>
        <Link href="/docs" className="underline underline-offset-2 hover:text-white">How it works</Link>
        <Link href="/status" className="underline underline-offset-2 hover:text-white">Status</Link>
        <button type="button" onClick={dismiss} className="ml-auto rounded-full border border-pot-border px-3 py-1 text-sm font-medium text-white hover:border-pot-muted" aria-label="Dismiss">
          Got it
        </button>
      </div>
    </div>
  )
}
