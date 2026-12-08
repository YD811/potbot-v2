import type { Condition, StageId } from '@/lib/garden/config'
import { AVAILABLE_ART, plantImage } from '@/lib/garden/state'

const EFFECT_FILTER: Record<Condition, string> = {
  rising: 'saturate(1.35) brightness(1.05)',
  healthy: 'none',
  frozen: 'saturate(0.55) brightness(1.12) hue-rotate(-12deg)',
  wilting: 'sepia(0.65) saturate(0.6) brightness(0.95)',
}

function Sparkles() {
  return (
    <g fill="#E9C46A">
      {[[22, 20, 7], [78, 14, 5], [84, 40, 4], [16, 46, 4]].map(([x, y, r], i) => (
        <path key={i} d={`M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z`} />
      ))}
    </g>
  )
}

function Flakes() {
  return (
    <g stroke="#8DB8E8" strokeWidth="1.4" strokeLinecap="round">
      {[[20, 22, 5], [80, 18, 6], [86, 46, 4], [14, 50, 4]].map(([x, y, r], i) => (
        <g key={i}>
          <line x1={x - r} y1={y} x2={x + r} y2={y} />
          <line x1={x - r / 2} y1={y - r * 0.87} x2={x + r / 2} y2={y + r * 0.87} />
          <line x1={x - r / 2} y1={y + r * 0.87} x2={x + r / 2} y2={y - r * 0.87} />
        </g>
      ))}
    </g>
  )
}

export function Plant({
  stage, condition, label, color, alt, src: forcedSrc, size = 'md', scaleByStage = false,
}: {
  stage: StageId
  condition: Condition
  label: string
  color: string
  alt: string
  src?: string
  size?: 'sm' | 'md' | 'lg'
  /** Card mode: plant width grows with the stage so market cap reads at a glance. */
  scaleByStage?: boolean
}) {
  const { src, effect } = forcedSrc ? { src: forcedSrc, effect: null } : plantImage(stage, condition, AVAILABLE_ART)
  const w = size === 'lg' ? 'w-56' : size === 'sm' ? 'w-24' : 'w-36'
  return (
    <div className={`relative ${scaleByStage ? '' : w} aspect-[2/3] select-none [container-type:inline-size]`} style={scaleByStage ? { width: `${58 + 8.4 * (stage - 1)}%`, maxWidth: 112 + 14 * (stage - 1) } : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        className="absolute inset-0 h-full w-full object-contain"
        style={{ filter: effect ? EFFECT_FILTER[effect] : undefined, transform: effect === 'wilting' ? 'rotate(-3deg)' : undefined }}
        loading="lazy"
        draggable={false}
      />
      {effect === 'rising' || effect === 'frozen' ? (
        <svg viewBox="0 0 100 150" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          {effect === 'rising' ? <Sparkles /> : <Flakes />}
        </svg>
      ) : null}
      {/* Sector name painted on the pot: cream lettering with a thin sector-colour rule under it. */}
      <span
        className="pointer-events-none absolute left-1/2 top-[83%] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center font-display font-semibold uppercase leading-none"
        style={{ fontSize: `${Math.min(9.5, 36 / Math.max(label.length, 1))}cqw`, letterSpacing: '0.12em', color: '#FFF3E2', textShadow: '0 1px 0 rgba(90,40,18,0.55), 0 0 6px rgba(90,40,18,0.25)' }}
      >
        {label}
        <span className="mt-[0.3em] block h-[0.18em] w-[70%] rounded-full" style={{ backgroundColor: color, boxShadow: '0 0 0 0.06em rgba(255,243,226,0.55)' }} />
      </span>
    </div>
  )
}
