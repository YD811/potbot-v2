'use client'

import { useEffect, useId, useState } from 'react'
import { plantArt, type Condition, type GrowthStage } from '@/lib/pocket-garden/model'
import type { SeedTraits } from '@/lib/pocket-garden/seed'

/** Art for a species. Violet is the v1 set; other species load from garden-v2 and fall back to v1 if missing. */
function speciesArt(v1: string, seed?: SeedTraits): string {
  if (!seed || seed.species === 'violet' || !v1.includes('/stage-')) return v1
  return v1.replace('/garden-v1/', `/garden-v2/${seed.species}/`)
}

// Pot geometry in a 100x150 box (the art is 2:3; measured from the v1 set, same pot in every image).
const RIM = '26,100.6 74,100.6 73.8,104.2 26.2,104.2'
const BODY = '26.6,104.2 73.4,104.2 66.8,139 64.6,143.6 60,145.6 40,145.6 35.4,143.6 33.2,139'

function PotGlaze({ seed }: { seed: SeedTraits }) {
  const id = useId().replace(/:/g, '')
  const ink = seed.rarity === 'legendary' ? '#E9C46A' : '#FFF3E2'
  return (
    <>
      {seed.glaze.color ? (
        <svg viewBox="0 0 100 150" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" style={{ mixBlendMode: 'color' }} aria-hidden>
          <polygon points={BODY} fill={seed.glaze.color} />
          <polygon points={RIM} fill={seed.glaze.color} />
        </svg>
      ) : null}
      {seed.pattern !== 'plain' || seed.rim ? (
        <svg viewBox="0 0 100 150" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            <clipPath id={`b${id}`}><polygon points={BODY} /></clipPath>
            <pattern id={`p${id}`} width="8" height="8" patternUnits="userSpaceOnUse">
              {seed.pattern === 'stripes' ? <rect x="0" y="0" width="8" height="1.6" fill={ink} /> : null}
              {seed.pattern === 'dots' ? <circle cx="4" cy="4" r="1.1" fill={ink} /> : null}
              {seed.pattern === 'waves' ? <path d="M0 5 Q2 3 4 5 T8 5" fill="none" stroke={ink} strokeWidth="0.8" /> : null}
              {seed.pattern === 'stars' ? <path d="M4 1.6L4.7 3.3L6.4 4L4.7 4.7L4 6.4L3.3 4.7L1.6 4L3.3 3.3Z" fill={ink} /> : null}
            </pattern>
          </defs>
          {seed.pattern !== 'plain' ? (
            <g clipPath={`url(#b${id})`} opacity={seed.rarity === 'legendary' ? 0.75 : 0.38}>
              <rect x="0" y="104" width="100" height="10" fill={`url(#p${id})`} />
              <rect x="0" y="133" width="100" height="14" fill={`url(#p${id})`} />
            </g>
          ) : null}
          {seed.rim ? <polygon points={RIM} fill={seed.rim} opacity="0.85" /> : null}
        </svg>
      ) : null}
    </>
  )
}

/** One plant in its pot, with the holder's own name for it painted on the pot. */
export function PocketPlant({
  stage,
  condition,
  name,
  size = 'md',
  pulse = false,
  seed,
}: {
  stage: GrowthStage | 0
  condition: Condition
  name: string
  size?: 'sm' | 'md' | 'lg'
  pulse?: boolean
  seed?: SeedTraits
}) {
  const base = plantArt({ stage, condition })
  const wanted = speciesArt(base, seed)
  const [src, setSrc] = useState(wanted)
  useEffect(() => setSrc(wanted), [wanted])
  const w = size === 'lg' ? 'w-64 sm:w-72' : size === 'sm' ? 'w-24' : 'w-40'
  const label = name.slice(0, 14)
  return (
    <div className={`relative ${w} aspect-[2/3] select-none [container-type:inline-size]`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        onError={() => { if (src !== base) setSrc(base) }}
        alt={`${name}: ${stage === 0 ? 'seed' : `stage ${stage}`}, ${condition}`}
        className={`absolute inset-0 h-full w-full object-contain transition-transform duration-500 ${pulse ? 'scale-105' : ''}`}
        draggable={false}
      />
      {seed ? <PotGlaze seed={seed} /> : null}
      <span
        className="pointer-events-none absolute left-1/2 top-[83%] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-display font-semibold uppercase leading-none"
        style={{
          fontSize: `${Math.min(9.5, 40 / Math.max(label.length, 1))}cqw`,
          letterSpacing: '0.1em',
          color: '#FFF3E2',
          textShadow: '0 1px 0 rgba(90,40,18,0.55), 0 0 6px rgba(90,40,18,0.25)',
        }}
      >
        {label}
      </span>
    </div>
  )
}

export function Sparkline({ points, className = '' }: { points: number[]; className?: string }) {
  if (points.length < 2) return null
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${((i / (points.length - 1)) * 100).toFixed(2)} ${(28 - ((p - min) / span) * 26).toFixed(2)}`).join(' ')
  const up = points[points.length - 1] >= points[0]
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={`h-8 w-full ${className}`} aria-hidden>
      <path d={d} fill="none" stroke={up ? '#9CCB6E' : '#E07A4F'} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function CoinGeckoCredit({ mode, capturedAt }: { mode?: 'live' | 'snapshot'; capturedAt?: string }) {
  return (
    <p className="text-xs text-pot-muted">
      Data by{' '}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener noreferrer" className="underline hover:text-white">
        CoinGecko API
      </a>
      {mode === 'snapshot' && capturedAt ? ` · recorded snapshot from ${new Date(capturedAt).toUTCString().slice(5, 22)} UTC` : mode === 'live' ? ' · live' : ''}
    </p>
  )
}
