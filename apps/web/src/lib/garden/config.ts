/**
 * Solana Garden configuration. Every number that decides how a plant looks lives here,
 * so the README and the UI legend can quote the same values.
 */

export type StageId = 1 | 2 | 3 | 4 | 5 | 6
export type Condition = 'rising' | 'healthy' | 'frozen' | 'wilting'

export const STAGES: { id: StageId; name: string; minUsd: number }[] = [
  { id: 1, name: 'Seedling', minUsd: 0 },
  { id: 2, name: 'Sprout', minUsd: 50e6 },
  { id: 3, name: 'Bud', minUsd: 250e6 },
  { id: 4, name: 'Bloom', minUsd: 1e9 },
  { id: 5, name: 'Full Bloom', minUsd: 5e9 },
  { id: 6, name: 'Tree', minUsd: 25e9 },
]

export const RULES = {
  /** Days in a row a Pot must hold above (or below) a boundary before its stage changes. */
  stageConfirmDays: 3,
  /** To drop a stage, market cap must sit this far below the current stage's floor. */
  stageDownBuffer: 0.1,
  wiltingAt7d: -0.1,
  risingAt7d: 0.15,
  frozenBand14d: 0.05,
  /** Max share of one token in the Pot's change calculation, so one giant cannot decide the plant alone. */
  tokenWeightCap: 0.4,
  membersPerPot: 20,
  minMembers: 3,
  minMarketCapUsd: 1e6,
  minVolumeUsd: 50e3,
  staleAfterHours: 36,
} as const

export type PotDef = {
  id: string
  label: string
  name: string
  color: string
  /** CoinGecko category ids, first one that exists wins. */
  categories: string[]
  blurb: string
}

/**
 * Order matters: a token joins the first Pot that lists it (one primary bed per token),
 * so narrow narratives come before broad ones.
 */
export const POTS: PotDef[] = [
  { id: 'memes', label: 'MEMES', name: 'Memes', color: '#E8A33D', categories: ['solana-meme-coins', 'meme-token'], blurb: 'Meme coins on Solana.' },
  { id: 'ai', label: 'AI', name: 'AI', color: '#5B7CFA', categories: ['solana-ai', 'ai-agents', 'artificial-intelligence'], blurb: 'AI and agent tokens on Solana.' },
  { id: 'depin', label: 'DePIN', name: 'DePIN', color: '#3F9C7A', categories: ['depin'], blurb: 'Physical infrastructure networks on Solana.' },
  { id: 'rwa', label: 'RWA', name: 'Real-world assets', color: '#9A7B4F', categories: ['real-world-assets-rwa', 'tokenized-assets'], blurb: 'Tokenized real-world assets on Solana.' },
  { id: 'gaming', label: 'GAMING', name: 'Gaming', color: '#C8577A', categories: ['gaming', 'play-to-earn'], blurb: 'Games and metaverse tokens on Solana.' },
  { id: 'payments', label: 'PAY', name: 'Payments', color: '#2E8FB8', categories: ['payment-solutions'], blurb: 'Payment tokens on Solana.' },
  { id: 'lst', label: 'LST', name: 'Liquid staking', color: '#7A5BD6', categories: ['solana-liquid-staking-tokens', 'liquid-staking-tokens', 'liquid-staking'], blurb: 'Liquid staked SOL.' },
  { id: 'defi', label: 'DeFi', name: 'DeFi', color: '#8E5BD6', categories: ['solana-defi', 'decentralized-finance-defi'], blurb: 'DEXs, lending and DeFi protocols on Solana.' },
]

export const SOLANA_ECOSYSTEM_CATEGORY = 'solana-ecosystem'

export const TREASURY_POT = {
  id: 'treasury',
  label: 'TREASURY',
  name: 'SOL treasuries',
  color: '#B08A2E',
  blurb: 'SOL held by public companies (CoinGecko public treasury data).',
}

/** Seasons: trend over the month against momentum over the week. See lib/garden/season.ts. */
export const SEASON_RULES = {
  /** The week has "turned" once it moves this far against the month's direction. */
  momentumTurn: 0.02,
  /** A sector within this many points of Solana's week moves "with" it. */
  relStrengthBand: 0.03,
  trendDays: 30,
  momentumDays: 7,
  tokenWeightCap: RULES.tokenWeightCap,
} as const

export type Season = 'summer' | 'autumn' | 'winter' | 'spring'

export const SEASON_COPY: Record<Season, string> = {
  summer: 'Up over the month and still rising this week',
  autumn: 'Up over the month, cooling this week',
  winter: 'Down over the month, not turning yet',
  spring: 'Down over the month, picking up this week',
}

export const SEASON_NAME: Record<Season, string> = { summer: 'Summer', autumn: 'Autumn', winter: 'Winter', spring: 'Spring' }
export const SEASON_DISCLAIMER = 'Seasons describe past prices. Not a forecast or investment advice.'

/**
 * Tokens left out of every Pot, in the Garden view and in the devnet POTFolios alike.
 * Rule: the price oracle's two sources (CoinGecko and Jupiter) disagree on the token by more than 3%,
 * so its price cannot be signed and a basket could not hold it. Remove an entry once the sources agree again.
 */
export const EXCLUDED_TOKENS: { id: string; symbol: string; reason: string; since: string }[] = [
  { id: 'stepn', symbol: 'GMT', reason: 'CoinGecko and Jupiter prices 3.7% to 5.3% apart (limit 3%)', since: '2026-12-09' },
]

export const ATTRIBUTION = 'Data provided by CoinGecko'
export const GARDEN_DISCLAIMER = 'Curated by category from CoinGecko data. Not investment advice.'
/** A donut slice smaller than this joins "Other". */
export const OTHER_BELOW = 0.03

// ── Hybrid Pots: tokenized stocks next to crypto, one theme each ─────────────────────────────

/** Where a sleeve's candidates come from. */
export type SleeveSource =
  | { ids: string[] }
  /** Top coins of CoinGecko categories that have a Solana address. */
  | { category: string | string[] }
  /** Public companies holding this asset (CoinGecko treasury data) that have an xStock in TREASURY_XSTOCK. */
  | { treasury: 'bitcoin' | 'solana' }

export type Sleeve = { kind: 'stock' | 'crypto'; source: SleeveSource; weightBps: number }

export type HybridPotDef = {
  id: string
  kind: 'hybrid'
  name: string
  color: string
  blurb: string
  sleeves: Sleeve[]
  maxLegs: 4
}

/**
 * CoinGecko does not tag tokenized stocks by sector, so the stock side of each theme is listed
 * here by hand. Curated by PotBot, not advice.
 */
export const THEME_MAP = {
  ai: ['nvidia-xstock', 'alphabet-xstock', 'meta-xstock', 'microsoft-xstock'],
  rails: ['circle-xstock', 'robinhood-xstock'],
  allweather: ['sp500-xstock', 'gold-xstock'],
} as const

/**
 * Listed company (ticker as CoinGecko's treasury data gives it) to its xStock. Explicit on
 * purpose: a company is matched only if it is written here, never by a similar name.
 * Curated by PotBot, not advice.
 */
export const TREASURY_XSTOCK: Record<string, string> = {
  'MSTR.US': 'microstrategy-xstock',
  'COIN.US': 'coinbase-xstock',
}

export const HYBRID_POTS: HybridPotDef[] = [
  {
    id: 'ai', kind: 'hybrid', name: 'AI: Chips & Compute', color: '#5B7CFA', maxLegs: 4,
    blurb: 'AI companies as tokenized stocks, next to AI and compute tokens on Solana.',
    sleeves: [
      { kind: 'stock', source: { ids: [...THEME_MAP.ai] }, weightBps: 5000 },
      { kind: 'crypto', source: { category: ['artificial-intelligence', 'depin'] }, weightBps: 5000 },
    ],
  },
  {
    id: 'btc', kind: 'hybrid', name: 'Bitcoin on Wall Street', color: '#F2A33A', maxLegs: 4,
    blurb: 'Listed companies that hold bitcoin, as tokenized stocks, next to bitcoin itself on Solana.',
    sleeves: [
      { kind: 'stock', source: { treasury: 'bitcoin' }, weightBps: 5000 },
      { kind: 'crypto', source: { ids: ['coinbase-wrapped-btc'] }, weightBps: 5000 },
    ],
  },
  {
    id: 'rails', kind: 'hybrid', name: 'Onchain Markets', color: '#3F9C7A', maxLegs: 4,
    blurb: 'The companies and the protocols that run markets onchain.',
    sleeves: [
      { kind: 'stock', source: { ids: [...THEME_MAP.rails] }, weightBps: 5000 },
      { kind: 'crypto', source: { ids: ['jupiter-exchange-solana', 'pyth-network'] }, weightBps: 5000 },
    ],
  },
  {
    id: 'allweather', kind: 'hybrid', name: 'All-Weather on Solana', color: '#9A7B4F', maxLegs: 4,
    blurb: 'US stocks and gold next to bitcoin and staked SOL.',
    sleeves: [
      { kind: 'stock', source: { ids: [...THEME_MAP.allweather] }, weightBps: 5000 },
      { kind: 'crypto', source: { ids: ['coinbase-wrapped-btc', 'jito-staked-sol'] }, weightBps: 5000 },
    ],
  },
]

export const HYBRID_RULES = {
  /** A leg needs this much liquidity in Solana DEX pools. A Solana address alone proves nothing. */
  minReserveUsd: 250_000,
  /** And this much 24h volume on Solana. */
  minSolanaVolumeUsd: 50_000,
  maxLegs: 4,
  /** No leg above this share of the Pot. */
  legCap: 0.4,
  /** With the cap, a Pot needs at least this many legs to add up to 100%. */
  minLegs: 3,
  /** Candidates looked at per category sleeve (largest first). */
  categoryCandidates: 15,
  historyDays: 90,
} as const

/** Never a leg, whatever a category or a list says. */
export const HYBRID_DENYLIST: readonly string[] = ['drift-protocol', 'drift-staked-sol']

export const HYBRID_DISCLAIMER = 'Thematic basket from CoinGecko categories. Not investment advice.'
export const XSTOCK_FLOAT_NOTE = 'xStock market cap = onchain float'
export const XSTOCK_TOOLTIP = 'Tokenized stock (Token-2022). Issuer can pause transfers and has a permanent delegate.'
/** Tokenized stocks in these Pots are xStocks; the issuer name is shown on each stock leg. */
export const XSTOCK_ISSUER = 'Backed (xStocks)'
