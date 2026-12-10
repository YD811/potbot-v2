/**
 * One-shot: create (or refresh) the PriceFeed account of every asset registered in pot_index.
 *
 *   npx tsx scripts/pot-index-create-price-feeds.ts [--dry]
 *
 * Reads every AssetConfig on-chain, takes its feed id, and writes a CoinGecko price with
 * `update_price`, which creates the PriceFeed on first use. Run once after `set_oracle`, so the
 * first holder transaction does not pay for account creation in its own budget. Safe to rerun.
 *
 * Signer: the oracle authority. ORACLE_AUTHORITY_SECRET (JSON byte array) if set, else the keypair
 * file at $POT_INDEX_ORACLE_KEYPAIR (default ~/.config/solana/id.json). It pays ~0.0014 SOL of
 * rent per new feed. Long-tail feeds need COINGECKO_PRO_API_KEY.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AnchorProvider, Program, Wallet, type Idl } from '@coral-xyz/anchor'
import { Connection, Keypair, Transaction, sendAndConfirmTransaction } from '@solana/web3.js'
import idl from '../src/lib/pot-index/idl.json'
import { bytesToFeedId, configPda } from '../src/lib/pot-index/client'
import { feedSource, priceFeedPda, scriptOracleSigner, updatePriceIxs } from '../src/lib/pot-index/coingecko-oracle.server'

const RPC = process.env.POT_INDEX_RPC ?? 'https://api.devnet.solana.com'
const KEYPAIR = process.env.POT_INDEX_ORACLE_KEYPAIR ?? path.join(os.homedir(), '.config/solana/id.json')
const dry = process.argv.includes('--dry')

async function main() {
  const oracle = scriptOracleSigner(Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR, 'utf8')))))
  const connection = new Connection(RPC, 'confirmed')
  const program = new Program(idl as Idl, new AnchorProvider(connection, new Wallet(oracle), { commitment: 'confirmed' }))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cfg = await (program.account as any).config.fetch(configPda())
  if (!cfg.oracleAuthority.equals(oracle.publicKey)) {
    throw new Error(`signer ${oracle.publicKey.toBase58()} is not the oracle authority (${cfg.oracleAuthority.toBase58()}): run pot-index-set-oracle.ts`)
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const assets = (await (program.account as any).assetConfig.all()) as { account: { feedId: number[]; enabled: boolean } }[]
  const feeds = Array.from(new Set(assets.filter((a) => a.account.enabled).map((a) => bytesToFeedId(a.account.feedId).toLowerCase())))
  const known = feeds.filter((f) => feedSource(f))
  for (const f of feeds.filter((x) => !feedSource(x))) console.log('skip (no CoinGecko source in coingecko-oracle.server.ts):', f)
  const existing = await connection.getMultipleAccountsInfo(known.map((f) => priceFeedPda(f)))
  console.log(`${assets.length} assets, ${known.length} feeds to write, ${existing.filter(Boolean).length} PriceFeed accounts exist`)
  if (dry) return known.forEach((f, i) => console.log(' ', feedSource(f)!.symbol.padEnd(8), priceFeedPda(f).toBase58(), existing[i] ? 'exists' : 'new'))

  // Six writes per transaction: well inside one packet and the default compute budget.
  for (let i = 0; i < known.length; i += 6) {
    const batch = known.slice(i, i + 6)
    const ixs = await updatePriceIxs(program, connection, oracle.publicKey, batch)
    const sig = await sendAndConfirmTransaction(connection, new Transaction().add(...ixs), [oracle])
    console.log('wrote', batch.map((f) => feedSource(f)!.symbol).join(' '), sig)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
