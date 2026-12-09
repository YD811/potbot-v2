import type { LegWeight } from './market'
import type { Theme } from './seed'

/** A seed packet: a basket the holder can plant. Live seeds come from POTfolio pots on-chain. */
export interface Seed {
  id: string
  name: string
  blurb: string
  legs: LegWeight[]
  /** index mint of the pot on-chain; null for demo seeds */
  potMint: string | null
  /** decides the native flower species of the seed */
  theme: Theme
}

/** Demo packets, used when no pot is readable (or in the labelled demo garden). */
export const DEMO_SEEDS: Seed[] = [
  { id: 'demo-blue', name: 'Blue Chips', blurb: 'Bitcoin, Ethereum and Solana in one plant.', legs: [{ symbol: 'BTC', weightBps: 5000 }, { symbol: 'ETH', weightBps: 3000 }, { symbol: 'SOL', weightBps: 2000 }], potMint: null, theme: 'crypto' },
  { id: 'demo-sol', name: 'Solana Core', blurb: 'SOL, staked SOL and Pyth.', legs: [{ symbol: 'SOL', weightBps: 5000 }, { symbol: 'JITOSOL', weightBps: 3000 }, { symbol: 'PYTH', weightBps: 2000 }], potMint: null, theme: 'solana' },
  { id: 'demo-stocks', name: 'Stocks & Tech', blurb: 'Tokenized Nasdaq and Tesla (xStocks).', legs: [{ symbol: 'QQQX', weightBps: 6000 }, { symbol: 'TSLAX', weightBps: 4000 }], potMint: null, theme: 'stock' },
  { id: 'demo-meme', name: 'Meme Patch', blurb: 'Dogecoin. Loud, fast, risky.', legs: [{ symbol: 'DOGE', weightBps: 10000 }], potMint: null, theme: 'meme' },
]
