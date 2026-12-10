/** Shapes shared by the pot analytics API route and the client component. */

/** [unix seconds, USD price] */
export type PricePoint = [number, number]

/** Market fields from CoinGecko `/coins/markets`. Null means CoinGecko returned no value. */
export interface CoinMarket {
  id: string
  symbol: string
  name: string
  image: string | null
  priceUsd: number | null
  marketCapUsd: number | null
  marketCapRank: number | null
  fdvUsd: number | null
  volume24hUsd: number | null
  change1hPct: number | null
  change24hPct: number | null
  change7dPct: number | null
  change30dPct: number | null
  change1yPct: number | null
  athUsd: number | null
  athChangePct: number | null
  sparkline7d: number[]
  lastUpdated: string | null
}

export interface AnalyticsLeg {
  mint: string
  symbol: string
  name: string
  /** CoinGecko coin id used for market data, or null when the asset has no mapping. */
  coingeckoId: string | null
  /** How the id was found: the registry symbol map (devnet test mints) or the mint address (mainnet). */
  idSource: 'symbol-map' | 'contract' | null
  weightBps: number
  /** Token amount the Pot holds now (display units). */
  amount: number
  /** Token amount behind one index token (display units). Constant between deposits, exits and rebalances. */
  unitsPerShare: number
  market: CoinMarket | null
  /** Hourly price history from CoinGecko, oldest first. Empty when market data is off. */
  history: PricePoint[]
}

export interface Window {
  key: '24h' | '7d' | '30d' | '90d'
  seconds: number
}

export const WINDOWS: Window[] = [
  { key: '24h', seconds: 86_400 },
  { key: '7d', seconds: 7 * 86_400 },
  { key: '30d', seconds: 30 * 86_400 },
  { key: '90d', seconds: 90 * 86_400 },
]

export interface Contribution {
  mint: string
  symbol: string
  /** Percentage points of the basket's move over the window that came from this leg. */
  pp: number
  /** The leg's own price change over the window, in %. */
  changePct: number
}

export interface WindowResult {
  key: Window['key']
  /** Move of the current basket per index token over the window, in %. */
  basketPct: number
  solPct: number | null
  contributions: Contribution[]
  /** True when some leg had no CoinGecko price at the window start, so the result leaves it out. */
  partial: boolean
}

export interface AnalyticsResponse {
  mode: 'live' | 'off'
  /** Why market data is off, in words the page can show. */
  offReason: string | null
  observedAt: string | null
  pot: {
    mint: string
    symbol: string
    supply: number
    cashUsd: number
    cashPerShare: number
  }
  legs: AnalyticsLeg[]
  /** SOL reference series from CoinGecko for the benchmark lines. */
  sol: { market: CoinMarket | null; history: PricePoint[] }
  /** Current basket per index token valued at CoinGecko prices over time (not the recorded NAV). */
  basket: PricePoint[]
  windows: WindowResult[]
}
