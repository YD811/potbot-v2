import type { Condition, Season, StageId } from './config'

export type GardenToken = {
  id: string
  symbol: string
  name: string
  image: string | null
  priceUsd: number | null
  marketCapUsd: number
  volume24hUsd: number
  /** Absent in snapshots recorded before the field existed. */
  change24h?: number | null
  change7d: number | null
  change14d: number | null
  /** Absent in snapshots recorded before seasons existed. */
  change30d?: number | null
}

export type GardenClimate = {
  /** The whole crypto market. Trend and momentum are null when the history call is unavailable. */
  market: { season: Season | null; trend30d: number | null; momentum7d: number | null; fearGreed: { value: number; sentiment: string } | null }
  /** Every Solana-native token the garden loaded, each counted once. */
  solana: { season: Season; trend30d: number; momentum7d: number; breadth: { up: number; total: number } }
  sectors: Record<string, { season: Season | null; trend30d: number | null; momentum7d: number | null; vsSolana: 'ahead' | 'with' | 'behind' | null }>
}

export type GardenPot = {
  id: string
  label: string
  name: string
  color: string
  blurb: string
  category: string | null
  status: 'ok' | 'nodata'
  members: GardenToken[]
  marketCapUsd: number
  change7d: number | null
  change14d: number | null
  stage: StageId
  stageName: string
  progress: number
  condition: Condition
  reason: string
  /** Daily Pot market cap, oldest first, last value = now. */
  daily: number[]
}

export type GardenTreasury = {
  id: string
  label: string
  name: string
  color: string
  blurb: string
  holdingsSol: number
  valueUsd: number
  companies: number
  top: { name: string; holdingsSol: number }[]
  stage: StageId
  stageName: string
  condition: Condition
  reason: string
}

export type GardenSnapshot = {
  mode: 'live' | 'snapshot'
  observedAt: string
  servedAt: string
  pots: GardenPot[]
  treasury: GardenTreasury | null
  note: string[]
  warnings: string[]
  /** Absent in snapshots recorded before seasons existed. */
  climate?: GardenClimate | null
  /** Hybrid Pots (tokenized stocks next to crypto). Not part of the sector Pots or of any share math. */
  hybrid?: HybridPot[]
}

export type HybridLeg = {
  id: string
  symbol: string
  name: string
  image: string | null
  isStock: boolean
  /** Issuer of a tokenized stock; null for crypto. */
  issuer: string | null
  /** Solana mint. */
  address: string
  priceUsd: number | null
  /** For a tokenized stock this is the onchain float, not the company's market cap. */
  marketCapUsd: number
  change7d: number | null
  change14d: number | null
  weightBps: number
  /** Liquidity in Solana DEX pools. */
  reserveUsd: number
  volume24hSolanaUsd: number
}

export type HybridPot = {
  id: string
  kind: 'hybrid'
  name: string
  color: string
  blurb: string
  status: 'ok' | 'nodata'
  reason: string
  legs: HybridLeg[]
  marketCapUsd: number
  reserveUsd: number
  change7d: number | null
  change14d: number | null
  /** 7-day change of each half of the Pot. */
  sleeveChange7d: { stock: number | null; crypto: number | null }
  /** Stocks minus tokens over 7 days, in points. Positive: the stocks did better. */
  narrativeGap: number | null
  stage: StageId
  stageName: string
  condition: Condition
  /** Each half as an index (100 at the start), daily, oldest first. Empty without history. */
  history: { stock: number[]; crypto: number[] }
}
