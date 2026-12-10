import { plantArt, type Condition, type GrowthStage } from '@/lib/pocket-garden/model'

/** One plant in its pot, with the holder's own name for it painted on the pot. */
export function PocketPlant({
  stage,
  condition,
  name,
  size = 'md',
  pulse = false,
}: {
  stage: GrowthStage | 0
  condition: Condition
  name: string
  size?: 'sm' | 'md' | 'lg'
  pulse?: boolean
}) {
  const w = size === 'lg' ? 'w-64 sm:w-72' : size === 'sm' ? 'w-24' : 'w-40'
  const label = name.slice(0, 14)
  return (
    <div className={`relative ${w} aspect-[2/3] select-none [container-type:inline-size]`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={plantArt({ stage, condition })}
        alt={`${name}: ${stage === 0 ? 'seed' : `stage ${stage}`}, ${condition}`}
        className={`absolute inset-0 h-full w-full object-contain transition-transform duration-500 ${pulse ? 'scale-105' : ''}`}
        draggable={false}
      />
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
