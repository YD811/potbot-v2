/**
 * Admin: point pot_index at its CoinGecko oracle authority.
 *
 *   npx tsx scripts/pot-index-set-oracle.ts show
 *   npx tsx scripts/pot-index-set-oracle.ts <oracle authority pubkey> [conf bps, default 50]
 *
 * Run right after upgrading a deployment to the PriceFeed build:
 *   1. grows the Config in place if it still has the older layout (`migrate_config`);
 *   2. `set_oracle`: the key `update_price` accepts and the confidence band it writes (1..200 bps).
 * The oracle authority is the web operator on devnet: the public key of POT_INDEX_FAUCET_KEYPAIR,
 * or of ORACLE_AUTHORITY_SECRET when a separate key is used. Pass the PUBLIC key only.
 *
 * Signer: $POT_INDEX_ADMIN_KEYPAIR (default ~/.config/solana/id.json), must be config.admin.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AnchorProvider, Program, Wallet, type Idl } from '@coral-xyz/anchor'
import { Connection, Keypair, PublicKey, SystemProgram } from '@solana/web3.js'
import idl from '../src/lib/pot-index/idl.json'
import { configPda } from '../src/lib/pot-index/client'

const RPC = process.env.POT_INDEX_RPC ?? 'https://api.devnet.solana.com'
const KEYPAIR = process.env.POT_INDEX_ADMIN_KEYPAIR ?? path.join(os.homedir(), '.config/solana/id.json')
// 8 (discriminator) + Config::INIT_SPACE of the PriceFeed build.
const CONFIG_LEN = 196

async function main() {
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR, 'utf8'))))
  const connection = new Connection(RPC, 'confirmed')
  const program = new Program(idl as Idl, new AnchorProvider(connection, new Wallet(admin), { commitment: 'confirmed' }))
  const [arg, bpsArg] = process.argv.slice(2)

  const acc = await connection.getAccountInfo(configPda())
  if (!acc) throw new Error('Config does not exist: run pot-index-devnet-init.ts first')
  const show = async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = await (program.account as any).config.fetch(configPda())
    console.log({ program: program.programId.toBase58(), admin: c.admin.toBase58(), oracleAuthority: c.oracleAuthority.toBase58(), oracleConfBps: c.oracleConfBps, maxPriceAgeSecs: Number(c.maxPriceAgeSecs) })
  }
  if (!arg || arg === 'show') {
    if (acc.data.length < CONFIG_LEN) return console.log(`Config has the older layout (${acc.data.length} bytes): pass the oracle authority to migrate and set it`)
    return show()
  }

  const authority = new PublicKey(arg)
  const confBps = Number(bpsArg ?? 50)
  if (!Number.isInteger(confBps) || confBps < 1 || confBps > 200) throw new Error('conf bps must be 1..200')

  if (acc.data.length < CONFIG_LEN) {
    const sig = await program.methods.migrateConfig().accounts({ admin: admin.publicKey, config: configPda(), systemProgram: SystemProgram.programId }).rpc()
    console.log(`config migrated (${acc.data.length} → ${CONFIG_LEN} bytes)`, sig)
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c = await (program.account as any).config.fetch(configPda())
  if (c.oracleAuthority.equals(authority) && c.oracleConfBps === confBps) console.log('oracle already set')
  else {
    const sig = await program.methods.setOracle(authority, confBps).accounts({ admin: admin.publicKey, config: configPda() }).rpc()
    console.log('set_oracle', sig)
  }
  await show()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
