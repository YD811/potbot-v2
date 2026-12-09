/**
 * CoinGecko coin ids for the assets a POTfolio can hold.
 *
 * Devnet legs are test mints that track real assets through their Pyth feeds, so CoinGecko cannot
 * find them by address: they are matched by the registry symbol here. On mainnet a leg is looked
 * up by its mint (`/coins/solana/contract/{mint}`) and this map is only the fallback.
 * Ids checked against coingecko.com on 2026-12-08.
 */
export const COINGECKO_ID_BY_SYMBOL: Record<string, string> = {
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

export const SOL_COINGECKO_ID = 'solana'

export function coingeckoUrl(id: string): string {
  return `https://www.coingecko.com/en/coins/${id}`
}
