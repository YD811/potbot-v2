/**
 * Hybrid Pots as POTFolios on devnet: one index token per Hybrid Pot.
 *
 * Devnet legs are plain test mints. Each is priced by the CoinGecko oracle from the real mainnet
 * mint below (feed id = sha256("coingecko:" + mint)), so a test xStock follows the real xStock price.
 * The test mints are ordinary SPL tokens: nothing here shows how the real tokenized stocks behave.
 *
 * Thematic baskets built by PotBot from CoinGecko data, not investment recommendations.
 */
import { hybridWeights } from './hybrid'

type DevnetAsset = { symbol: string; name: string; mint: string; decimals: number; expo: number; coingeckoId: string; isStock: boolean }

/** Test assets the Hybrid Pots need beyond the registry (CRCLX, GRASS, JUP, JITOSOL and PYTH exist already). */
export const HYBRID_DEVNET_ASSETS: DevnetAsset[] = [
  { symbol: 'NVDAX', name: 'NVIDIA xStock', mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', decimals: 8, expo: -8, coingeckoId: 'nvidia-xstock', isStock: true },
  { symbol: 'GOOGLX', name: 'Alphabet xStock', mint: 'XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN', decimals: 8, expo: -8, coingeckoId: 'alphabet-xstock', isStock: true },
  { symbol: 'MSTRX', name: 'MicroStrategy xStock', mint: 'XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ', decimals: 8, expo: -8, coingeckoId: 'microstrategy-xstock', isStock: true },
  { symbol: 'COINX', name: 'Coinbase xStock', mint: 'Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu', decimals: 8, expo: -8, coingeckoId: 'coinbase-xstock', isStock: true },
  { symbol: 'HOODX', name: 'Robinhood xStock', mint: 'XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg', decimals: 8, expo: -8, coingeckoId: 'robinhood-xstock', isStock: true },
  { symbol: 'SPYX', name: 'SP500 xStock', mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', decimals: 8, expo: -8, coingeckoId: 'sp500-xstock', isStock: true },
  { symbol: 'GLDX', name: 'Gold xStock', mint: 'Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re', decimals: 8, expo: -8, coingeckoId: 'gold-xstock', isStock: true },
  { symbol: 'CBBTC', name: 'Coinbase Wrapped BTC', mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', decimals: 8, expo: -8, coingeckoId: 'coinbase-wrapped-btc', isStock: false },
  { symbol: 'RENDER', name: 'Render', mint: 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof', decimals: 8, expo: -8, coingeckoId: 'render-token', isStock: false },
]

const DEFS: Array<{ hybridId: string; name: string; symbol: string; stocks: string[]; tokens: string[] }> = [
  { hybridId: 'ai', name: 'AI: Chips & Compute', symbol: 'HAI', stocks: ['NVDAX', 'GOOGLX'], tokens: ['RENDER', 'GRASS'] },
  { hybridId: 'btc', name: 'Bitcoin on Wall Street', symbol: 'HBTC', stocks: ['MSTRX', 'COINX'], tokens: ['CBBTC'] },
  { hybridId: 'rails', name: 'Onchain Markets', symbol: 'HRAILS', stocks: ['CRCLX', 'HOODX'], tokens: ['JUP', 'PYTH'] },
  { hybridId: 'allweather', name: 'All-Weather on Solana', symbol: 'HALL', stocks: ['SPYX', 'GLDX'], tokens: ['CBBTC', 'JITOSOL'] },
]

/** Weights by the Hybrid rule: half stocks, half tokens, equal inside a half, no leg above 40%. */
export const HYBRID_DEVNET_POTS: Array<{ hybridId: string; name: string; symbol: string; legs: Array<[string, number]> }> = DEFS.map(d => {
  const w = hybridWeights([{ weightBps: 5000, legs: d.stocks.length }, { weightBps: 5000, legs: d.tokens.length }])
  if (!w) throw new Error(`Hybrid Pot ${d.symbol} cannot meet the leg cap`)
  return { hybridId: d.hybridId, name: d.name, symbol: d.symbol, legs: [...d.stocks.map((s, i): [string, number] => [s, w[0][i]]), ...d.tokens.map((s, i): [string, number] => [s, w[1][i]])] }
})

export function hybridIdForSymbol(symbol: string): string | null {
  return HYBRID_DEVNET_POTS.find(p => p.symbol === symbol)?.hybridId ?? null
}

export const HYBRID_POT_DEVNET_NOTE = 'Devnet test tokens priced by the real xStock price from CoinGecko.'
export const HYBRID_POT_DISCLAIMER = 'Hybrid Pots are thematic baskets built by PotBot from CoinGecko data. They are not investment recommendations. Devnet test tokens only.'
