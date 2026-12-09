import type { Condition, StageId } from './config'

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
}
