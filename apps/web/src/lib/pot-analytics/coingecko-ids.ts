/**
 * CoinGecko coin ids for the assets a POTfolio can hold.
 *
 * Devnet legs are test mints that track real assets through their Pyth feeds, so CoinGecko cannot
 * find them by address: they are matched by the registry symbol here. On mainnet a leg is looked
 * up by its mint (`/coins/solana/contract/{mint}`) and this map is only the fallback.
 * Ids checked against coingecko.com on 2026-12-08.
 */
import { GARDEN_DEVNET_ASSETS } from '@/lib/garden/devnet-pots'
import { HYBRID_DEVNET_ASSETS } from '@/lib/garden/hybrid-devnet'

const BASE_IDS: Record<string, string> = {
  JUP: 'jupiter-exchange-solana',
  BONK: 'bonk',
  WIF: 'dogwifcoin',
  SOL: 'solana',
  BTC: 'bitcoin',
  ETH: 'ethereum',
  BNB: 'binancecoin',
  XRP: 'ripple',
  JITOSOL: 'jito-staked-sol',
  PYTH: 'pyth-network',
  DOGE: 'dogecoin',
  TSLAX: 'tesla-xstock',
  QQQX: 'nasdaq-xstock',
}

/**
 * Base registry plus every Garden and Hybrid devnet leg (MSTRX, COINX, CBBTC, ...). Without them the
 * "market view" of a Garden or Hybrid POTfolio showed dashes for those legs.
 */
export const COINGECKO_ID_BY_SYMBOL: Record<string, string> = {
  ...Object.fromEntries([...GARDEN_DEVNET_ASSETS, ...HYBRID_DEVNET_ASSETS].map((a) => [a.symbol.toUpperCase(), a.coingeckoId])),
  ...BASE_IDS,
}

export const SOL_COINGECKO_ID = 'solana'

export function coingeckoUrl(id: string): string {
  return `https://www.coingecko.com/en/coins/${id}`
}
