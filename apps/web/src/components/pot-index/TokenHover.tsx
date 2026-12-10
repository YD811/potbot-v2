'use client'

import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import type { TokenInfo } from '@/app/api/pot-index/token-info/route'
import { POT_INDEX_ASSETS, POT_INDEX_SETTINGS } from '@/lib/pot-index/registry'
import { TOKEN_ABOUT } from '@/lib/pot-index/token-about'

export function useTokenInfo() {
  return useQuery({
    queryKey: ['pot-index', 'token-info'],
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const r = await fetch('/api/pot-index/token-info')
      const j = (await r.json()) as { tokens: Record<string, TokenInfo> }
      return j.tokens ?? {}
    },
  })
}

export const fmtUsd = (n: number | null | undefined, digits = 2) =>
  n === null || n === undefined ? '—' : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${n.toLocaleString(undefined, { maximumFractionDigits: digits })}`

const signed = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`)

/** The card itself: market data for the real asset a leg tracks, or what we know while it loads. */
export function TokenCard({ symbol, extra }: { symbol: string; extra?: ReactNode }) {
  const info = useTokenInfo()
  const sym = symbol.toUpperCase()
  const t = info.data?.[sym]
  const fallbackName = POT_INDEX_ASSETS.find((a) => a.symbol.toUpperCase() === sym)?.name?.replace(' (test)', '') ?? sym
  const about = t?.about ?? TOKEN_ABOUT[sym] ?? null
  return (
    <span className="block w-72 max-w-[calc(100vw-2.5rem)] rounded-xl border border-pot-border bg-pot-card p-3 text-left text-sm font-normal normal-case tracking-normal shadow-xl">
      <span className="flex items-center gap-2">
        {t?.image ? <img src={t.image} alt="" className="h-6 w-6 rounded-full" /> : <span className="h-6 w-6 rounded-full border border-pot-border" />}
        <span className="truncate font-semibold text-white">{t?.name ?? fallbackName}</span>
        <span className="text-pot-muted">{sym}</span>
        {t?.rank ? <span className="ml-auto rounded-full border border-pot-border px-1.5 py-0.5 text-[11px] text-pot-muted">#{t.rank}</span> : null}
      </span>
      {about && <span className="mt-2 block leading-snug text-pot-muted">{about}</span>}
      {t ? (
        <>
          <span className="mt-2 flex items-baseline justify-between">
            <span className="text-lg font-bold tabular-nums text-white">{fmtUsd(t.price, t.price < 1 ? 4 : 2)}</span>
            {t.change24h !== null && (
              <span className={`font-semibold tabular-nums ${t.change24h >= 0 ? 'text-pot-green' : 'text-pot-accent'}`}>{signed(t.change24h)} 24h</span>
            )}
          </span>
          <span className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-pot-muted">
            <span>7 days</span><span className="text-right tabular-nums text-white">{signed(t.change7d)}</span>
            <span>Market cap</span><span className="text-right tabular-nums text-white">{fmtUsd(t.marketCap)}</span>
            <span>Volume 24h</span><span className="text-right tabular-nums text-white">{fmtUsd(t.volume24h)}</span>
          </span>
        </>
      ) : (
        <span className="mt-2 block text-pot-muted">{info.isLoading ? 'Loading market data…' : 'No market data right now.'}</span>
      )}
      {extra}
      {t && (
        // A span, not a link: the card often sits inside a card that is itself a link.
        <span
          role="link"
          tabIndex={0}
          className="mt-2 inline-block cursor-pointer text-pot-accent underline-offset-2 hover:underline"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            window.open(t.url, '_blank', 'noopener,noreferrer')
          }}
        >
          View on CoinGecko ↗
        </span>
      )}
      <span className="mt-1 block text-[11px] text-pot-muted">Data: CoinGecko{POT_INDEX_SETTINGS.cluster !== 'mainnet-beta' ? ' · the devnet leg is a test token that tracks this asset' : ''}</span>
    </span>
  )
}

/**
 * Wraps a symbol; hovering, keyboard focus or a tap shows the token card. Safe inside a link:
 * a tap opens the card instead of following the link.
 */
export function TokenHover({ symbol, children, align = 'left', extra }: { symbol: string; children: ReactNode; align?: 'left' | 'right'; extra?: ReactNode }) {
  const [open, setOpen] = useState(false)
  if (!symbol) return <>{children}</>
  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <span
        role="button"
        tabIndex={0}
        aria-expanded={open}
        className="cursor-pointer border-b border-dotted border-pot-muted/60"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        {children}
      </span>
      {open && (
        <span className={`absolute top-full z-40 pt-2 ${align === 'right' ? 'right-0' : 'left-0'}`} onClick={(e) => { e.preventDefault(); e.stopPropagation() }}>
          <TokenCard symbol={symbol} extra={extra} />
        </span>
      )}
    </span>
  )
}
