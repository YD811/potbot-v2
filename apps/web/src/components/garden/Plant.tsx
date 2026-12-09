'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import type { Condition, StageId } from '@/lib/garden/config'
import { getPlantSprite, heroLoader, spriteLoader, type ArtSpecies, type SpriteCondition } from '@/lib/garden/garden-art'

const WIDTH = { xs: 'w-10', sm: 'w-24', md: 'w-36', lg: 'w-64', xl: 'w-72', fill: 'w-full' } as const
const SIZES = { xs: '40px', sm: '96px', md: '144px', lg: '256px', xl: '(min-width: 768px) 288px, 176px', fill: '(min-width: 1024px) 320px, (min-width: 640px) 44vw, 80vw' } as const

/**
 * One sprite in a fixed 2:3 frame: the WebP's own alpha, object-fit contain, bottom aligned.
 * Nothing is masked or cropped in CSS. The only shadow is a soft ellipse on the ground under the pot.
 * Swapping the sprite crossfades in 150 ms. `sway` lets the plant breathe (off under reduced motion).
 */
export function Sprite({
  path, alt, size = 'md', priority = false, sway = false, swayDelay = 0, ground = true, className = '',
}: {
  path: string
  alt: string
  size?: keyof typeof WIDTH
  priority?: boolean
  sway?: boolean
  swayDelay?: number
  /** Ground shadow under the pot. Off for sprites that are not a pot. */
  ground?: boolean
  className?: string
}) {
  const [prev, setPrev] = useState<string | null>(null)
  const last = useRef(path)
  useEffect(() => {
    if (last.current === path) return
    setPrev(last.current)
    last.current = path
    const t = setTimeout(() => setPrev(null), 160)
    return () => clearTimeout(t)
  }, [path])
  const img = (p: string, a: string, cls: string) => (
    <Image loader={spriteLoader} src={p} alt={a} fill sizes={SIZES[size]} priority={priority} draggable={false} className={`object-contain object-bottom ${cls}`} />
  )
  return (
    <div className={`relative aspect-[2/3] shrink-0 select-none ${WIDTH[size]} ${className}`}>
      {ground ? <span className="garden-ground" aria-hidden /> : null}
      {prev ? img(prev, '', 'garden-fade-out') : null}
      <div key={path} className={`absolute inset-0 ${sway ? 'garden-breathe' : ''}`} style={sway ? { animationDelay: `${swayDelay}s` } : undefined}>{img(path, alt, priority ? '' : 'garden-fade-in')}</div>
    </div>
  )
}

/** A Pot's plant: species, stage 1 to 6 and condition resolve to one sprite. */
export function Plant({
  stage, condition, species = null, alt, size = 'md', priority = false, sway = false, swayDelay = 0, className = '',
}: {
  stage: StageId
  condition: SpriteCondition | Condition
  /** Which flower; null is the generic one. */
  species?: ArtSpecies | null
  alt: string
  size?: keyof typeof WIDTH
  priority?: boolean
  sway?: boolean
  swayDelay?: number
  className?: string
}) {
  return <Sprite className={className} path={getPlantSprite(species, stage, condition)} alt={alt} size={size} priority={priority} sway={sway && condition !== 'nodata' && condition !== 'dormant'} swayDelay={swayDelay} />
}

/** 16:9 hero illustration on its own cream panel, so it reads the same in light and dark theme. */
export function GardenHero({ path, alt, priority = false, wide = false, className = '' }: { path: string; alt: string; priority?: boolean; /** Crop to a shorter banner on desktop (the shelf sits in the lower part of the picture). */ wide?: boolean; className?: string }) {
  return (
    <div className={`relative aspect-video overflow-hidden rounded-3xl border border-pot-border bg-[#F4EFE6] ${wide ? 'md:aspect-[5/2]' : ''} ${className}`}>
      <Image loader={heroLoader} src={path} alt={alt} fill priority={priority} sizes="(min-width: 1152px) 1104px, 100vw" className="object-cover object-bottom" draggable={false} />
    </div>
  )
}
