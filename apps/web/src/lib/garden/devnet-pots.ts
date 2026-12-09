/**
 * Garden Pots as POTFolios on devnet: one index token per Solana Garden narrative.
 *
 * Legs are the top 3 or 4 Solana-native tokens of each narrative, weights by market cap with no
 * token above 40%, taken from the recorded Garden snapshot of 2026-12-08 19:54 UTC (CoinGecko data).
 * Devnet legs are test mints priced by the CoinGecko oracle from the real mainnet mint below
 * (feed id = sha256("coingecko:" + mint)), the same route as the Long Tail assets.
 *
 * These are categories built by PotBot from CoinGecko data, not investment recommendations.
 */

/** Test assets the Garden Pots need beyond the base devnet registry (JITOSOL, JUP, BONK, WIF exist already). */
export const GARDEN_DEVNET_ASSETS: Array<{ symbol: string; name: string; mint: string; decimals: number; expo: number; coingeckoId: string }> = [
  { symbol: 'TRUMP', name: 'Official Trump', mint: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', decimals: 6, expo: -10, coingeckoId: 'official-trump' },
  { symbol: 'PENGU', name: 'Pudgy Penguins', mint: '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv', decimals: 6, expo: -10, coingeckoId: 'pudgy-penguins' },
  { symbol: 'ARC', name: 'AI Rig Complex', mint: '61V8vBaqAGMpgDQi4JcAwo1dmBGHsyhzodcPqnEVpump', decimals: 6, expo: -10, coingeckoId: 'ai-rig-complex' },
  { symbol: 'CLAUDIA', name: 'Claudia', mint: '2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM', decimals: 6, expo: -10, coingeckoId: 'claudia-2' },
  { symbol: 'PIPPIN', name: 'pippin', mint: 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump', decimals: 6, expo: -10, coingeckoId: 'pippin' },
  { symbol: 'AVA', name: 'Ava AI', mint: 'DKu9kykSfbN5LBfFXtNNDPaX35o4Fv6vJ9FKk7pZpump', decimals: 6, expo: -10, coingeckoId: 'ava-ai' },
  { symbol: 'GRASS', name: 'Grass', mint: 'Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs', decimals: 9, expo: -10, coingeckoId: 'grass' },
  { symbol: 'ZBCN', name: 'Zebec Network', mint: 'ZBCNpuD7YMXzTHB2fhGkGi78MNsHGLRXUhRewNRm9RU', decimals: 6, expo: -10, coingeckoId: 'zebec-network' },
  { symbol: 'HNT', name: 'Helium', mint: 'hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux', decimals: 8, expo: -10, coingeckoId: 'helium' },
  { symbol: 'BLESS', name: 'Bless', mint: 'A1t2UviBYwyfYZDJyKY2W6Td8ritgsCriUDuNaAQN49S', decimals: 9, expo: -10, coingeckoId: 'bless-2' },
  { symbol: 'ONYC', name: 'OnRe Tokenized Reinsurance', mint: '5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5', decimals: 9, expo: -8, coingeckoId: 'onyc' },
  { symbol: 'CARDS', name: 'Collector Crypt', mint: 'CARDSccUMFKoPRZxt5vt3ksUbxEFEcnZ3H2pd3dKxYjp', decimals: 6, expo: -10, coingeckoId: 'collector-crypt' },
  { symbol: 'CRCLX', name: 'Circle xStock', mint: 'XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1', decimals: 8, expo: -8, coingeckoId: 'circle-xstock' },
  { symbol: 'INF8', name: 'Infinity Gaming', mint: 'J6MZ299GjaeEXMk7easK9NkpiRHKsmxnQDr2ZqiqVYUL', decimals: 9, expo: -10, coingeckoId: 'infinity-gaming' },
  { symbol: 'ZYLO', name: 'Zylo Ecosystem', mint: 'HnGCbLLonRzNRAFHqv5AbvZ4FixMkUQztE2egh4sAmqZ', decimals: 9, expo: -10, coingeckoId: 'zylo-ecosystem' },
  { symbol: 'MPLX', name: 'Metaplex', mint: 'METAewgxyPbgwsseH8T16a39CQ5VyVxZi9zXiDPY18m', decimals: 6, expo: -10, coingeckoId: 'metaplex' },
  // GMT (next by market cap) is left out: CoinGecko and Jupiter disagree on it by more than the oracle's 3% limit.
  { symbol: 'IDLE', name: 'IdleMine', mint: 'BjcRmwm8e25RgjkyaFE56fc7bxRgGPw96JUkXRJFEroT', decimals: 9, expo: -10, coingeckoId: 'idlemine' },
  { symbol: 'BNSOL', name: 'Binance Staked SOL', mint: 'BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85', decimals: 9, expo: -8, coingeckoId: 'binance-staked-sol' },
  { symbol: 'JUPSOL', name: 'Jupiter Staked SOL', mint: 'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v', decimals: 9, expo: -8, coingeckoId: 'jupiter-staked-sol' },
  { symbol: 'MSOL', name: 'Marinade Staked SOL', mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', decimals: 9, expo: -8, coingeckoId: 'msol' },
  { symbol: 'PUMP', name: 'Pump.fun', mint: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', decimals: 6, expo: -10, coingeckoId: 'pump-fun' },
  { symbol: 'JLP', name: 'Jupiter Perpetuals LP', mint: '27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4', decimals: 6, expo: -8, coingeckoId: 'jupiter-perpetuals-liquidity-provider-token' },
  { symbol: 'RAY', name: 'Raydium', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', decimals: 6, expo: -8, coingeckoId: 'raydium' },
]

/** One POTFolio per Garden narrative. `gardenId` links it to /garden/<id>. Weights in basis points. */
export const GARDEN_DEVNET_POTS: Array<{ gardenId: string; name: string; symbol: string; legs: Array<[string, number]> }> = [
  { gardenId: 'memes', name: 'Garden · Memes', symbol: 'GMEMES', legs: [['TRUMP', 3150], ['PENGU', 2950], ['BONK', 2300], ['WIF', 1600]] },
  { gardenId: 'ai', name: 'Garden · AI', symbol: 'GAI', legs: [['ARC', 4000], ['CLAUDIA', 2550], ['PIPPIN', 1950], ['AVA', 1500]] },
  { gardenId: 'depin', name: 'Garden · DePIN', symbol: 'GDEPIN', legs: [['GRASS', 4000], ['ZBCN', 3950], ['HNT', 1150], ['BLESS', 900]] },
  { gardenId: 'rwa', name: 'Garden · RWA', symbol: 'GRWA', legs: [['ONYC', 4000], ['CARDS', 3200], ['CRCLX', 2800]] },
  { gardenId: 'gaming', name: 'Garden · Gaming', symbol: 'GGAMING', legs: [['INF8', 4000], ['ZYLO', 2450], ['MPLX', 2300], ['IDLE', 1250]] },
  { gardenId: 'lst', name: 'Garden · Liquid staking', symbol: 'GLST', legs: [['JITOSOL', 3850], ['BNSOL', 3450], ['JUPSOL', 1850], ['MSOL', 850]] },
  { gardenId: 'defi', name: 'Garden · DeFi', symbol: 'GDEFI', legs: [['PUMP', 3500], ['JUP', 2750], ['JLP', 2400], ['RAY', 1350]] },
]

export const GARDEN_POT_SYMBOLS: ReadonlySet<string> = new Set(GARDEN_DEVNET_POTS.map(p => p.symbol))

export function gardenIdForSymbol(symbol: string): string | null {
  return GARDEN_DEVNET_POTS.find(p => p.symbol === symbol)?.gardenId ?? null
}

export const GARDEN_POT_DISCLAIMER =
  'Garden Pots are narrative baskets built by PotBot from CoinGecko categories and market data. They are not investment recommendations. Devnet test tokens only.'
