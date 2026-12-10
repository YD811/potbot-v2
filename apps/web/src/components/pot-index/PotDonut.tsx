'use client'

import { useState } from 'react'
import { assetByMint } from '@/lib/pot-index/registry'
import type { PotView } from '@/lib/pot-index/client'
import { legColor } from './CompositionBar'
import { TokenHover, useTokenInfo } from './TokenHover'

const signed = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`)

/**
 * The POTfolio as a pie: one slice per asset by target weight (or by value held, once there is
 * money inside), with a legend that carries each token's card and its 7-day move.
 */
export function PotDonut({ pot, actualUsd, cashUsd }: { pot: PotView; actualUsd?: number[]; cashUsd?: number }) {
  const info = useTokenInfo()
  const [hover, setHover] = useState<number | null>(null)
  const held = (actualUsd?.reduce((s, v) => s + v, 0) ?? 0) + (cashUsd ?? 0)
  const byValue = !!actualUsd && held > 1
  const slices = pot.legs.map((l, i) => {
    const a = assetByMint(l.mint.toBase58())
    const w = byValue ? (actualUsd![i] ?? 0) / held : l.weightBps / 10_000
    return { i, symbol: a?.symbol ?? l.mint.toBase58().slice(0, 4), name: a?.name?.replace(' (test)', '') ?? 'Token', w, target: l.weightBps / 100 }
  })
  if (byValue && cashUsd && cashUsd / held > 0.001) slices.push({ i: -1, symbol: 'USDC', name: 'Waiting to be bought in', w: cashUsd / held, target: 0 })

  const R = 15.9155 // circumference 100: a slice's dash length is its percentage
  const GAP = slices.length > 1 ? 0.8 : 0
  let offset = 25 // start at 12 o'clock
  const focus = hover !== null ? slices.find((s) => s.i === hover) : null

  return (
    <div className="grid items-center gap-6 sm:grid-cols-[auto_1fr]">
      <svg viewBox="0 0 42 42" className="mx-auto h-48 w-48 sm:h-52 sm:w-52" role="img" aria-label={`Weights: ${slices.map((s) => `${s.symbol} ${(s.w * 100).toFixed(1)}%`).join(', ')}`}>
        {slices.map((s) => {
          const len = Math.max(0, s.w * 100 - GAP)
          const el = (
            <circle
              key={s.i}
              cx="21"
              cy="21"
              r={R}
              fill="none"
              stroke={s.i < 0 ? '#9A9A9A' : legColor(s.i)}
              strokeOpacity={hover === null || hover === s.i ? 1 : 0.3}
              strokeWidth={hover === s.i ? 7.5 : 6.5}
              strokeDasharray={`${len} ${100 - len}`}
              strokeDashoffset={offset}
              className="cursor-pointer transition-all duration-150"
              onMouseEnter={() => setHover(s.i)}
              onMouseLeave={() => setHover(null)}
            >
              <title>{`${s.symbol}: ${(s.w * 100).toFixed(1)}%`}</title>
            </circle>
          )
          offset -= s.w * 100
          return el
        })}
        <text x="21" y="20" textAnchor="middle" fill="currentColor" className="text-white" style={{ fontSize: focus ? 4.4 : 5.2, fontWeight: 700 }}>
          {focus ? `${(focus.w * 100).toFixed(1)}%` : pot.legs.length}
        </text>
        <text x="21" y="25" textAnchor="middle" fill="currentColor" className="text-pot-muted" style={{ fontSize: 2.8 }}>
          {focus ? focus.symbol : 'assets'}
        </text>
      </svg>
      <div>
        <p className="mb-2 text-sm text-pot-muted">{byValue ? 'By value held now. Hover a token for its market data.' : 'By target weight. Hover a token for its market data.'}</p>
        <ul className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
          {slices.map((s, k) => {
            const t = info.data?.[s.symbol.toUpperCase()]
            return (
              <li
                key={s.i}
                className={`flex items-center gap-2 rounded-lg px-2 py-1 text-[15px] transition ${hover === s.i ? 'bg-pot-border/40' : ''}`}
                onMouseEnter={() => setHover(s.i)}
                onMouseLeave={() => setHover(null)}
              >
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: s.i < 0 ? '#9A9A9A' : legColor(s.i) }} />
                {s.i < 0 ? (
                  <span className="font-semibold text-white">USDC</span>
                ) : (
                  <TokenHover symbol={s.symbol} align={k % 2 === 1 ? 'right' : 'left'}>
                    <span className="font-semibold text-white">{s.symbol}</span>
                  </TokenHover>
                )}
                <span className="truncate text-pot-muted">{s.name}</span>
                <span className="ml-auto shrink-0 font-mono text-sm tabular-nums text-white">{(s.w * 100).toFixed(1)}%</span>
                {s.i >= 0 && (
                  <span className={`w-14 shrink-0 text-right font-mono text-xs tabular-nums ${t?.change7d == null ? 'text-pot-muted' : t.change7d >= 0 ? 'text-pot-green' : 'text-pot-accent'}`} title="7-day price change of the real asset">
                    {signed(t?.change7d)}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
