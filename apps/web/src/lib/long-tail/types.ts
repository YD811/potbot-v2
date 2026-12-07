/** Shared between the server adapter, the fixture snapshot and the Portfolio Lab UI. */

export type DataSource = 'coingecko-onchain' | 'coingecko-onchain-snapshot'

export type PoolFlag = 'new-pool' | 'thin-reserve' | 'reserve-volume-mismatch'

export type PoolInfo = {
  address: string
  name: string | null
  dex: string | null
  reserveUsd: number | null
  volume24hUsd: number | null
  createdAt: string | null
  flags: PoolFlag[]
}

export type AssetSnapshot = {
  source: DataSource
  network: 'solana'
  mint: string
  name: string | null
  symbol: string | null
  decimals: number | null
  priceUsd: number | null
  marketCapUsd: number | null
  fdvUsd: number | null
  volume24hUsd: number | null
  totalReserveUsd: number | null
  lastTradeTimestamp: number | null
  pools: PoolInfo[]
  /** When the source data was observed: capture time for snapshots, fetch time for live calls. */
  observedAt: string
  servedAt: string
  cacheTtlSeconds: number
  protocolEligibility: 'unverified'
  usage: 'analytics-only'
}

export type LabStatus = {
  mode: 'live' | 'snapshot'
  source: DataSource
  snapshotCapturedAt: string | null
  demoMints: { mint: string; symbol: string }[]
}
