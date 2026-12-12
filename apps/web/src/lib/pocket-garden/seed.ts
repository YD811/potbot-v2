/**
 * Seed draw for Pocket Garden: every plant gets its own flower species and pot (glaze, pattern, rim,
 * rarity), drawn from a hash anyone can recompute:
 *
 *   sha256("potbot-seed|<edition>|<wallet>|<potMint>")
 *
 * One result per wallet + pot + edition, so there is nothing to re-roll: another watering or deposit
 * never changes it, and nothing rewards buying more. Cosmetic only: no money, no claim, no promise.
 * MVP is an image drawn in code; a soulbound cNFT of the same traits is the planned next step
 * (see /mnt/project-files/long-tail/pocket-garden/seed-mechanics.md).
 */

export const SEED_EDITION = 'E1'

export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary'
export type Species = 'violet' | 'sunflower' | 'olive' | 'hibiscus' | 'plumbago' | 'fern' | 'azalea' | 'lavender'
export type Pattern = 'plain' | 'stripes' | 'dots' | 'waves' | 'stars'
export type Theme = 'crypto' | 'solana' | 'stock' | 'meme'

export const RARITY_ODDS: { rarity: Rarity; weight: number }[] = [
  { rarity: 'common', weight: 60 },
  { rarity: 'uncommon', weight: 25 },
  { rarity: 'rare', weight: 12 },
  { rarity: 'legendary', weight: 3 },
]

/** Which species a pot's theme grows most of the time. */
export const THEME_SPECIES: Record<Theme, Species> = {
  solana: 'violet',
  crypto: 'sunflower',
  stock: 'olive',
  meme: 'hibiscus',
}
export const ALL_SPECIES: Species[] = ['violet', 'sunflower', 'olive', 'hibiscus', 'plumbago', 'fern', 'azalea', 'lavender']
/** Chance (in 100) that a seed grows a species from outside its pot's theme. */
export const CROSS_SPECIES_PCT = 15

export interface Glaze {
  id: string
  name: string
  /** body colour laid over the terracotta with a colour blend, so the pot keeps its shading */
  color: string | null
}

export const GLAZES: Record<Rarity, Glaze[]> = {
  common: [
    { id: 'terracotta', name: 'Terracotta', color: null },
    { id: 'sand', name: 'Sand', color: '#D9B98C' },
  ],
  uncommon: [
    { id: 'sage', name: 'Sage', color: '#8FAE7E' },
    { id: 'ocean', name: 'Ocean', color: '#4F86B5' },
    { id: 'coral', name: 'Coral', color: '#E8836B' },
  ],
  rare: [
    { id: 'plum', name: 'Plum', color: '#7B4A8C' },
    { id: 'midnight', name: 'Midnight', color: '#2E3A66' },
  ],
  legendary: [
    { id: 'midnight', name: 'Midnight', color: '#2E3A66' },
    { id: 'plum', name: 'Plum', color: '#7B4A8C' },
  ],
}

export const PATTERNS: Record<Rarity, Pattern[]> = {
  common: ['plain'],
  uncommon: ['stripes', 'dots'],
  rare: ['waves', 'stars'],
  legendary: ['stars'],
}

export const RIM: Record<Rarity, string | null> = {
  common: null,
  uncommon: null,
  rare: '#F3E6CF',
  legendary: '#E9C46A',
}

export interface SeedTraits {
  hash: string
  edition: string
  rarity: Rarity
  species: Species
  /** true when the species is the pot theme's own one */
  native: boolean
  glaze: Glaze
  pattern: Pattern
  rim: string | null
}

// ── sha256 (small, sync, dependency-free; inputs are short ASCII strings) ──
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input)
  const bitLen = bytes.length * 8
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 4, bitLen >>> 0)
  view.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32))
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const w = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh
  }
  return Array.from(h, (x) => (x >>> 0).toString(16).padStart(8, '0')).join('')
}

export function seedInput(wallet: string, potKey: string, edition = SEED_EDITION): string {
  return `potbot-seed|${edition}|${wallet}|${potKey}`
}

/** Each trait reads its own 4 bytes of the hash, so traits are independent. */
function slot(hash: string, i: number): number {
  return parseInt(hash.slice(i * 8, i * 8 + 8), 16)
}

export function drawSeed(wallet: string, potKey: string, theme: Theme, edition = SEED_EDITION): SeedTraits {
  const hash = sha256Hex(seedInput(wallet, potKey, edition))
  const roll = slot(hash, 0) % 100
  let acc = 0
  let rarity: Rarity = 'common'
  for (const r of RARITY_ODDS) {
    acc += r.weight
    if (roll < acc) {
      rarity = r.rarity
      break
    }
  }
  const nativeSpecies = THEME_SPECIES[theme]
  const cross = slot(hash, 1) % 100 < CROSS_SPECIES_PCT
  const others = ALL_SPECIES.filter((s) => s !== nativeSpecies)
  const species = cross ? others[slot(hash, 2) % others.length] : nativeSpecies
  const glazes = GLAZES[rarity]
  const patterns = PATTERNS[rarity]
  return {
    hash,
    edition,
    rarity,
    species,
    native: !cross,
    glaze: glazes[slot(hash, 3) % glazes.length],
    pattern: patterns[slot(hash, 4) % patterns.length],
    rim: RIM[rarity],
  }
}

/** Main theme of a basket = the category carrying the most weight. */
export function themeOf(legs: { category?: string; weightBps: number }[]): Theme {
  const w: Record<string, number> = {}
  for (const l of legs) {
    const c = l.category === 'solana' || l.category === 'stock' || l.category === 'meme' ? l.category : 'crypto'
    w[c] = (w[c] ?? 0) + l.weightBps
  }
  return ((Object.entries(w).sort((a, b) => b[1] - a[1])[0]?.[0]) as Theme) ?? 'crypto'
}

export const SPECIES_NAME: Record<Species, string> = {
  violet: 'Violet',
  sunflower: 'Sunflower',
  olive: 'Olive',
  hibiscus: 'Hibiscus',
  plumbago: 'Blue Star',
  fern: 'Fern',
  azalea: 'Azalea',
  lavender: 'Lavender',
}

export const RARITY_NAME: Record<Rarity, string> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', legendary: 'Legendary' }
