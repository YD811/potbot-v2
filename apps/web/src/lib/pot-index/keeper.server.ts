import 'server-only'
import { PublicKey } from '@solana/web3.js'
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import registry from '@/lib/pot-index/assets.devnet.json'
import { buildDeposit, fetchAllPots, fetchPot, fetchPotsBalances, type PotView } from '@/lib/pot-index/client'
import { PRICE_ORACLE } from '@/lib/pot-index/coingecko-oracle.server'
import { allocateAsKeeper, assertDevnet, operatorConnection, operatorKeypair, potProgram, priceAccountsFor, refreshPrices, sendWithPrices } from '@/lib/pot-index/operator.server'

/**
 * Devnet keeper: deploys idle USDC cash of every live POTfolio into its basket.
 *
 * A deposit lands as USDC in the Pot's cash vault. Right after the deposit the web operator tries
 * to buy the legs (tx/submit); when that fails (RPC hiccup, price refused, function timeout) the
 * cash used to stay in USDC forever and the index sat at $1.0000. This keeper retries every few
 * minutes. `rebalance_open/close` is permissionless and every bound is checked on-chain (toward
 * target only, max trade size, oracle band), so the keeper only plans amounts.
 *
 * Devnet only: the operator is the test-token market maker (it mints the bought leg into the vault).
 * On mainnet the fill is a Jupiter swap and this file is not used.
 */

/** Cash below this (USDC base units) is left alone: one trade must be ≥ $0.50 after the margin. */
const MIN_IDLE_CASH = 1_000_000 // $1

export interface KeeperPotResult {
  mint: string
  symbol: string
  idleCashUsd: number
  trades: string[]
  errors: string[]
}

export async function runKeeper(opts: { mints?: string[]; maxPots?: number } = {}): Promise<KeeperPotResult[]> {
  assertDevnet()
  const op = operatorKeypair()
  const connection = operatorConnection()
  let pots: PotView[]
  if (opts.mints?.length) {
    const got = await Promise.all(opts.mints.map((m) => fetchPot(connection, new PublicKey(m))))
    pots = got.filter((p): p is PotView => !!p)
  } else pots = await fetchAllPots(connection)
  const balances = await fetchPotsBalances(connection, pots)
  const idle = pots
    .map((p) => ({ p, cash: balances[p.address.toBase58()]?.cash ?? 0 }))
    .filter((x) => x.cash >= MIN_IDLE_CASH)
    .sort((a, b) => b.cash - a.cash)
    .slice(0, opts.maxPots ?? 6)

  const out: KeeperPotResult[] = []
  // Sequential: trades share the operator's fee payer and price writes.
  for (const { p, cash } of idle) {
    const errors: string[] = []
    let trades: string[] = []
    try {
      const feeds = p.legs.map((l) => l.feedId)
      const accounts = PRICE_ORACLE === 'coingecko' ? priceAccountsFor(op, feeds) : await refreshPrices(connection, op, feeds)
      trades = await allocateAsKeeper(connection, op, p, accounts, errors)
    } catch (e) {
      errors.push(e instanceof Error ? e.message.slice(0, 400) : String(e))
    }
    const r = { mint: p.indexMint.toBase58(), symbol: p.symbol, idleCashUsd: cash / 1e6, trades, errors }
    if (errors.length) console.warn('[potfolio keeper]', JSON.stringify(r))
    out.push(r)
  }
  return out
}

/**
 * Devnet demo liquidity: the operator mints itself test USDC, deposits it into `mint` and buys the
 * basket. The index tokens stay with the operator. Labelled as PotBot devnet seed liquidity
 * wherever it is shown; never counted as user deposits.
 */
export async function seedPot(mintStr: string, amountUsdc: number): Promise<{ deposit: string; trades: string[]; errors: string[] }> {
  assertDevnet()
  // Up to 5,000 per call on previews, so example POTfolios can show different sizes (levels); 500 in production.
  const max = process.env.VERCEL_ENV === 'production' ? 500 : 5000
  if (!(amountUsdc >= 1 && amountUsdc <= max)) throw new Error(`seed amount must be 1..${max} USDC`)
  const op = operatorKeypair()
  const connection = operatorConnection()
  const pot = await fetchPot(connection, new PublicKey(mintStr))
  if (!pot) throw new Error('pot not found')
  const usdcMint = new PublicKey(registry.usdcMint)
  const treasury = new PublicKey(registry.treasury)
  const opUsdc = getAssociatedTokenAddressSync(usdcMint, op.publicKey)
  const feeds = pot.legs.map((l) => l.feedId)
  const priceUpdates = priceAccountsFor(op, feeds)
  const program = potProgram(connection, op.publicKey)
  const depositIxs = await buildDeposit(program, { pot, user: op.publicKey, usdcMint, treasury, amountUsdc, minSharesOut: 0, referrer: null, priceUpdates })
  const deposit = await sendWithPrices(connection, op, feeds, [
    createAssociatedTokenAccountIdempotentInstruction(op.publicKey, opUsdc, op.publicKey, usdcMint),
    createMintToInstruction(usdcMint, opUsdc, op.publicKey, BigInt(Math.round(amountUsdc * 1e6))),
    ...depositIxs,
  ])
  const errors: string[] = []
  const trades = await allocateAsKeeper(connection, op, pot, priceUpdates, errors)
  return { deposit, trades, errors }
}
