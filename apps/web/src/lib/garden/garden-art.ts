import type { Condition, Season, StageId } from './config'

/**
 * Garden art: one typed manifest for every sprite under public/garden-v2 (the structure of the
 * art handoff's manifest.json, which is kept next to the files and checked by a test).
 *
 * Every sprite is a 2:3 canvas with the pot on the same baseline, in two sizes:
 *   <path>.webp      512 x 768
 *   <path>@2x.webp  1024 x 1536
 * Heroes are 16:9: <path>-1280.webp and <path>-1920.webp.
 * A sprite is referred to by its path without size or extension; the loaders pick the file.
 */

const ROOT = '/garden-v2'
const BASE = `${ROOT}/Solana-Garden`
const CONDITIONS = `${ROOT}/Solana-Garden-Conditions`
const SPECIES = `${ROOT}/Solana-Garden-Species`

export const SPRITE = { width: 512, height: 768 } as const
export const HERO_SIZE = { width: 1920, height: 1080 } as const

export type ArtSpecies = 'hibiscus' | 'plumbago' | 'azalea'
export const ART_SPECIES: readonly ArtSpecies[] = ['hibiscus', 'plumbago', 'azalea']
export const SPECIES_LABEL: Record<ArtSpecies, string> = { hibiscus: 'Coral hibiscus', plumbago: 'Blue plumbago', azalea: 'Pink azalea' }

/** A plant's look: the four market conditions, plus dormant and no data. */
export type SpriteCondition = Condition | 'dormant' | 'nodata'
export const ART_CONDITIONS: readonly Condition[] = ['healthy', 'rising', 'frozen', 'wilting']
export const ART_STAGES: readonly StageId[] = [1, 2, 3, 4, 5, 6]

const STAGE_SLUG: Record<StageId, string> = { 1: 'seedling', 2: 'sprout', 3: 'bud', 4: 'bloom', 5: 'fullbloom', 6: 'tree' }

export const STATE_ART = { dormant: `${BASE}/state-dormant`, nodata: `${BASE}/state-nodata` } as const
export const TREASURY_ART = `${BASE}/pot-treasury`

export type Mood = 'thriving' | 'growing' | 'steady' | 'thirsty' | 'wilting'
export const MOOD_ART: Record<Mood, string> = {
  thriving: `${BASE}/mood-thriving`, growing: `${BASE}/mood-growing`, steady: `${BASE}/mood-steady`, thirsty: `${BASE}/mood-thirsty`, wilting: `${BASE}/mood-wilting`,
}
export const MOOD_LABEL: Record<Mood, string> = { thriving: 'Thriving', growing: 'Growing', steady: 'Steady', thirsty: 'Thirsty', wilting: 'Wilting' }

export type Signal = 'sun' | 'rain' | 'frost' | 'pests' | 'sprouts'
export const SIGNAL_ART: Record<Signal, string> = {
  sun: `${BASE}/signal-sun`, rain: `${BASE}/signal-rain`, frost: `${BASE}/signal-frost`, pests: `${BASE}/signal-pests`, sprouts: `${BASE}/signal-sprouts`,
}

export const HERO_ART = { base: `${BASE}/hero-garden`, conditions: `${CONDITIONS}/hero-garden` } as const

/**
 * The sprite for a plant. `species` null is the generic (purple) flower.
 * Dormant and no data have one sprite each, whatever the species and stage.
 */
export function getPlantSprite(species: ArtSpecies | null, stage: StageId, condition: SpriteCondition): string {
  if (condition === 'dormant') return STATE_ART.dormant
  if (condition === 'nodata') return STATE_ART.nodata
  if (species) return `${SPECIES}/${species}/stage-${stage}-${condition}`
  return condition === 'healthy' ? `${BASE}/stage-${stage}-${STAGE_SLUG[stage]}` : `${CONDITIONS}/stage-${stage}-${condition}`
}

/**
 * Which flower grows in which sector. The one map for the Solana Garden and for anything else
 * that plants a sector's seed (Pocket Garden). `null` is the generic flower.
 * Beds next to each other never share a species: in a row, and one above the other in the
 * two-column and four-column grids (Payments, drawn as an empty pot until it has data, is the
 * one exception in the four-column grid).
 */
export const SECTOR_SPECIES: Record<string, ArtSpecies | null> = {
  memes: 'hibiscus',
  ai: 'plumbago',
  depin: null,
  rwa: 'hibiscus',
  gaming: 'azalea',
  payments: 'plumbago',
  lst: 'hibiscus',
  defi: null,
}

/** Flowers of the Hybrid Pots (keyed by Hybrid Pot id, a separate set of ids from the sectors). */
export const HYBRID_SPECIES: Record<string, ArtSpecies | null> = { ai: 'plumbago', btc: 'hibiscus', rails: 'azalea', allweather: null }

export const speciesForSector = (sectorId: string): ArtSpecies | null => SECTOR_SPECIES[sectorId] ?? null

/** Mood of a Pot, from the same numbers as its condition. */
export function moodFor(condition: Condition, change7d: number | null): Mood {
  if (condition === 'rising') return 'thriving'
  if (condition === 'wilting') return 'wilting'
  if (condition === 'frozen') return 'thirsty'
  return change7d !== null && change7d > 0 ? 'growing' : 'steady'
}

/** Weather drawn for a season. */
export const SEASON_SIGNAL: Record<Season, Signal> = { summer: 'sun', autumn: 'rain', winter: 'frost', spring: 'sprouts' }

/** Hero illustration for a season: the conditions shelf in the cold half of the year, the base shelf in the warm half. */
export const heroForSeason = (season: Season | null | undefined): string => (season === 'winter' || season === 'autumn' ? HERO_ART.conditions : HERO_ART.base)

/** next/image loaders: the files are prebuilt, so nothing is resized at request time. */
export const spriteLoader = ({ src, width }: { src: string; width: number }) => `${src}${width > SPRITE.width ? '@2x' : ''}.webp`
export const heroLoader = ({ src, width }: { src: string; width: number }) => `${src}-${width > 1280 ? 1920 : 1280}.webp`

/** Every file the manifest promises, as public paths. */
export function allArtFiles(): string[] {
  const sprites = new Set<string>([STATE_ART.dormant, STATE_ART.nodata, TREASURY_ART, ...Object.values(MOOD_ART), ...Object.values(SIGNAL_ART)])
  for (const species of [null, ...ART_SPECIES]) for (const stage of ART_STAGES) for (const c of ART_CONDITIONS) sprites.add(getPlantSprite(species, stage, c))
  return [
    ...[...sprites].flatMap(s => [`${s}.webp`, `${s}@2x.webp`]),
    ...Object.values(HERO_ART).flatMap(h => [`${h}-1280.webp`, `${h}-1920.webp`]),
  ]
}

/** Share cards are drawn from PNG copies (360 x 540) of the plant sprites and the no-data pot: <path>.png. */
export function shareCardFiles(): string[] {
  const out = new Set<string>([`${STATE_ART.nodata}.png`])
  for (const species of [null, ...ART_SPECIES]) for (const stage of ART_STAGES) for (const c of ART_CONDITIONS) out.add(`${getPlantSprite(species, stage, c)}.png`)
  return [...out]
}
