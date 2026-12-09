/**
 * One-shot devnet bootstrap for pot_index.
 *
 *   npx tsx scripts/pot-index-devnet-init.ts
 *
 * Needs: deployed program (anchor deploy), a funded keypair at $POT_INDEX_ADMIN_KEYPAIR
 * (default ~/.config/solana/id.json). Creates test mints (tUSDC, tSOL, tETH, tBTC), initializes
 * the config, registers assets with real Pyth feed ids, creates the flagship Pot, and writes
 * src/lib/pot-index/assets.devnet.json for the web app.
 *
 * Prices: by default the CoinGecko oracle (PRICE_ORACLE=coingecko): the admin names itself oracle
 * authority, writes a CoinGecko price and registers each asset in one transaction, then hands the
 * oracle to the web operator: set POT_INDEX_ORACLE_AUTHORITY to the operator's public key (the
 * POT_INDEX_FAUCET_KEYPAIR wallet, or the ORACLE_AUTHORITY_SECRET key). With COINGECKO_PRO_API_KEY
 * set, the long-tail tokens (priced from DEX pools, no Pyth feed) are listed too.
 * PRICE_ORACLE=pyth uses Hermes (needs PYTH_API_KEY).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AnchorProvider, Program, Wallet, type Idl } from '@coral-xyz/anchor'
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from '@solana/web3.js'
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from '@solana/spl-token'
import idl from '../src/lib/pot-index/idl.json'
import { assetPda, buildCreatePot, configPda, feedIdToBytes, potPda } from '../src/lib/pot-index/client'
import { buildWithPythUpdates } from '../src/lib/pot-index/pyth-post'
import { coingeckoFeedId, LONG_TAIL, PRICE_ORACLE, priceFeedPda, registerFeedSource, updatePriceIxs } from '../src/lib/pot-index/coingecko-oracle.server'
import { grindKeypair, INDEX_MINT_PREFIX } from '../src/lib/pot-index/vanity'

const RPC = process.env.POT_INDEX_RPC ?? 'https://api.devnet.solana.com'
const BPF_LOADER_UPGRADEABLE = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111')
const programDataPda = (programId: PublicKey) => PublicKey.findProgramAddressSync([programId.toBuffer()], BPF_LOADER_UPGRADEABLE)[0]
const KEYPAIR = process.env.POT_INDEX_ADMIN_KEYPAIR ?? path.join(os.homedir(), '.config/solana/id.json')
const OUT = path.join(__dirname, '../src/lib/pot-index/assets.devnet.json')
// Pre-ground vanity mints (solana-keygen grind --starts-with Pot:N) in $POT_INDEX_VANITY_DIR; consumed one per Pot.
const VANITY_DIR = process.env.POT_INDEX_VANITY_DIR
function takeVanityKeypair(): Keypair | null {
  if (!VANITY_DIR || !fs.existsSync(VANITY_DIR)) return null
  const f = fs.readdirSync(VANITY_DIR).find((n) => n.startsWith('Pot') && n.endsWith('.json'))
  if (!f) return null
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(VANITY_DIR, f), 'utf8'))))
  fs.renameSync(path.join(VANITY_DIR, f), path.join(VANITY_DIR, f + '.used'))
  return kp
}

// Devnet asset table: test mints with REAL Pyth feed ids. Only feeds entitled on the free Pyth tier
// (checked Oct 10: majors, SOL/JitoSOL/PYTH, DOGE, TSLA, QQQ). Others (JUP, BONK, WIF, NVDA…) need the paid tier.
type Cat = 'crypto' | 'solana' | 'stock' | 'meme'
const ASSETS: Array<{ sym: string; name: string; decimals: number; feed: string; cat: Cat; logo?: string }> = [
  { sym: 'SOL', name: 'Solana', decimals: 9, feed: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d', cat: 'solana' },
  { sym: 'BTC', name: 'Bitcoin', decimals: 8, feed: '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43', cat: 'crypto' },
  { sym: 'ETH', name: 'Ethereum', decimals: 8, feed: '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace', cat: 'crypto' },
  { sym: 'BNB', name: 'BNB', decimals: 8, feed: '0x2f95862b045670cd22bee3114c39763a4a08beeb663b145d283c31d7d1101c4f', cat: 'crypto' },
  { sym: 'XRP', name: 'XRP', decimals: 6, feed: '0xec5d399846a9209f3fe5881d70aae9268c94339ff9817e8d18ff19fa05eea1c8', cat: 'crypto' },
  { sym: 'JITOSOL', name: 'Jito Staked SOL', decimals: 9, feed: '0x67be9f519b95cf24338801051f9a808eff0a578ccb388db73b7f6fe1de019ffb', cat: 'solana' },
  { sym: 'PYTH', name: 'Pyth Network', decimals: 6, feed: '0x0bbf28e9a841a1cc788f6a361b17ca072d0ea3098a1e5df1c3922d06719579ff', cat: 'solana' },
  { sym: 'DOGE', name: 'Dogecoin', decimals: 8, feed: '0xdcef50dd0a4cd2dcc17e45df1676dcb336a11a61c69df7a0299b0150c672d25c', cat: 'meme' },
  { sym: 'TSLAX', name: 'Tesla (xStock)', decimals: 8, feed: '0x16dad506d7db8da01c87581c87ca897a012a153557d4d578c3b9c9e1bc0632f1', cat: 'stock' },
  { sym: 'QQQX', name: 'Nasdaq-100 (xStock)', decimals: 8, feed: '0x9695e2b96ea7b3859da9ed25b7a46a920a776e2fdae19a7bcfdf2b219230452d', cat: 'stock' },
]
// Long tail: no Pyth feed on the free tier, priced by CoinGecko from Solana DEX pools. The feed id
// is sha256("coingecko:" + mainnet mint). Needs the Pro key (on-chain endpoint) and the CoinGecko oracle.
const LONG_TAIL_ON = PRICE_ORACLE === 'coingecko' && Boolean(process.env.COINGECKO_PRO_API_KEY)
if (LONG_TAIL_ON) {
  for (const t of LONG_TAIL) ASSETS.push({ sym: t.symbol, name: t.name, decimals: t.decimals, feed: coingeckoFeedId(t.mint), cat: t.symbol === 'JUP' ? 'solana' : 'meme' })
}

// Showcase Pots (created by the admin, idempotent by symbol).
const POTS: Array<{ name: string; symbol: string; legs: Array<[string, number]>; maxTradeBps?: number }> = [
  { name: 'Solana Blue Chips', symbol: 'SBC', legs: [['SOL', 5000], ['BTC', 3000], ['ETH', 2000]], maxTradeBps: 2500 },
  { name: 'Solana Native', symbol: 'SOLN', legs: [['SOL', 5000], ['JITOSOL', 3000], ['PYTH', 2000]], maxTradeBps: 2500 },
  { name: 'Majors 5', symbol: 'MJR5', legs: [['BTC', 3500], ['ETH', 2500], ['SOL', 2000], ['BNB', 1000], ['XRP', 1000]], maxTradeBps: 2500 },
  { name: 'Wall St on Solana', symbol: 'WSTS', legs: [['TSLAX', 4000], ['QQQX', 4000], ['SOL', 2000]], maxTradeBps: 2500 },
  { name: 'Doge & Sol', symbol: 'DGSL', legs: [['DOGE', 6000], ['SOL', 4000]], maxTradeBps: 2500 },
]
if (LONG_TAIL_ON) POTS.push({ name: 'Solana Long Tail', symbol: 'LTAIL', legs: [['JUP', 4000], ['BONK', 3000], ['WIF', 3000]], maxTradeBps: 2500 })

// The registry file may not list these feeds yet (first run, or a fresh program address).
for (const a of ASSETS) if (!a.feed.startsWith('0x') || a.feed.length !== 66) throw new Error(`bad feed id for ${a.sym}`)
if (PRICE_ORACLE === 'coingecko') for (const a of ASSETS) if (!LONG_TAIL.some((t) => t.symbol === a.sym)) registerFeedSource(a.feed, a.sym)

async function main() {
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR, 'utf8'))))
  const connection = new Connection(RPC, 'confirmed')
  const wallet = new Wallet(admin)
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' })
  const program = new Program(idl as Idl, provider)
  console.log('admin', admin.publicKey.toBase58(), 'program', program.programId.toBase58())

  const existing = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null
  // A registry written for another program address (a fresh deployment): keep its mints, not its Pots.
  const freshProgram = Boolean(existing) && existing.programId !== program.programId.toBase58()

  // 1. Mints (reuse if the file already has them).
  const mk = async (sym: string, decimals: number) => {
    if (existing?.assets?.[sym]?.mint) return new PublicKey(existing.assets[sym].mint)
    if (sym === 'USDC' && existing?.usdcMint && existing.usdcMint !== SystemProgram.programId.toBase58()) {
      return new PublicKey(existing.usdcMint)
    }
    const m = await createMint(connection, admin, admin.publicKey, null, decimals)
    console.log('mint', sym, m.toBase58())
    return m
  }
  const usdc = await mk('USDC', 6)
  const mints: Record<string, PublicKey> = {}
  for (const a of ASSETS) mints[a.sym] = await mk(a.sym, a.decimals)

  // 2. Config.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cfg = await (program.account as any).config.fetchNullable(configPda())
  if (!cfg) {
    await program.methods
      .initConfig(admin.publicKey, new (await import('@coral-xyz/anchor')).BN(30))
      // init_config only accepts the upgrade authority, checked against the program's ProgramData account.
      .accounts({ admin: admin.publicKey, config: configPda(), usdcMint: usdc, program: program.programId, programData: programDataPda(program.programId), systemProgram: SystemProgram.programId })
      .rpc()
    console.log('config initialized')
  } else {
    console.log('config exists')
  }

  // 2b. CoinGecko oracle: the admin writes the prices while it registers assets.
  if (PRICE_ORACLE === 'coingecko') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = await (program.account as any).config.fetch(configPda())
    if (!c.oracleAuthority.equals(admin.publicKey)) {
      await program.methods.setOracle(admin.publicKey, c.oracleConfBps || 50).accounts({ admin: admin.publicKey, config: configPda() }).rpc()
      console.log('oracle authority: admin (for registration)')
    }
  }

  // 3. Assets.
  for (const a of ASSETS) {
    const mint = mints[a.sym]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const acc = await (program.account as any).assetConfig.fetchNullable(assetPda(mint))
    if (acc) continue
    const registerIx = (priceUpdate: PublicKey) =>
      program.methods
        .registerAsset(feedIdToBytes(a.feed))
        .accounts({ admin: admin.publicKey, config: configPda(), mint, priceUpdate, asset: assetPda(mint), systemProgram: SystemProgram.programId })
        .instruction()
    if (PRICE_ORACLE === 'coingecko') {
      // Write the feed's price (creates its PriceFeed) and register against it: one transaction.
      const price = await updatePriceIxs(program, connection, admin.publicKey, [a.feed])
      await sendAndConfirmTransaction(connection, new Transaction().add(...price, await registerIx(priceFeedPda(a.feed))), [admin])
      console.log('registered', a.sym, '(CoinGecko price feed)')
      continue
    }
    // register_asset refuses a feed without a live price, so post one in the same transaction.
    const txs = await buildWithPythUpdates(connection, wallet, [a.feed], async ([priceUpdate]) => [
      await program.methods
        .registerAsset(feedIdToBytes(a.feed))
        .accounts({ admin: admin.publicKey, config: configPda(), mint, priceUpdate, asset: assetPda(mint), systemProgram: SystemProgram.programId })
        .instruction(),
    ])
    for (const { tx, signers } of txs) {
      if (signers.length) tx.sign(signers as never[])
      const signed = await wallet.signTransaction(tx)
      const sig = await connection.sendRawTransaction(signed.serialize())
      await connection.confirmTransaction(sig, 'confirmed')
    }
    console.log('registered', a.sym)
  }

  // 4. Faucet stock for the admin (1,000,000 tUSDC) + market-maker inventory per asset (~$2M notional each).
  const inventory: Array<[PublicKey, bigint]> = [[usdc, 1_000_000n * 1_000_000n]]
  for (const a of ASSETS) {
    const units = a.sym === 'BTC' ? 25n : a.sym === 'ETH' ? 1_000n : a.sym === 'TSLAX' || a.sym === 'QQQX' ? 5_000n : a.sym === 'BNB' ? 3_000n : a.sym === 'XRP' || a.sym === 'DOGE' ? 10_000_000n : 20_000n
    inventory.push([mints[a.sym], units * 10n ** BigInt(a.decimals)])
  }
  for (const [mint, amt] of inventory) {
    const acc = await getOrCreateAssociatedTokenAccount(connection, admin, mint, admin.publicKey)
    // Mints reused from an earlier deployment may have another mint authority (the operator): skip.
    if (acc.amount === 0n) await mintTo(connection, admin, mint, acc.address, admin, amt).catch((e) => console.log('skip mintTo', mint.toBase58(), String(e).slice(0, 80)))
  }

  // Hand the oracle to the web operator, which writes prices with each transaction.
  if (PRICE_ORACLE === 'coingecko') {
    const writer = process.env.POT_INDEX_ORACLE_AUTHORITY
    if (!writer) {
      console.log('POT_INDEX_ORACLE_AUTHORITY not set: the oracle authority stays the admin; hand it over with pot-index-set-oracle.ts')
    } else if (!new PublicKey(writer).equals(admin.publicKey)) {
      await program.methods.setOracle(new PublicKey(writer), 50).accounts({ admin: admin.publicKey, config: configPda() }).rpc()
      console.log('oracle authority set to', writer)
    }
  }

  // Retire the v1 flagship (JUP leg, not priceable on the free Pyth tier): disable the asset, pause the Pot.
  if (existing?.assets?.JUP?.mint) {
    const jupMint = new PublicKey(existing.assets.JUP.mint)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const a = await (program.account as any).assetConfig.fetchNullable(assetPda(jupMint))
    if (a?.enabled) {
      await program.methods.updateAsset({ enabled: false, feedId: null }).accounts({ admin: admin.publicKey, config: configPda(), asset: assetPda(jupMint), priceUpdate: null } as never).rpc()
      console.log('disabled asset JUP')
    }
    if (existing.flagship) {
      const oldMint = new PublicKey(existing.flagship)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldPot = await (program.account as any).pot.fetchNullable(potPda(oldMint))
      if (oldPot && !oldPot.paused) {
        await program.methods.setPotParams({ paused: true, depositCapUsd: null }).accounts({ creator: admin.publicKey, pot: potPda(oldMint) }).rpc()
        console.log('paused old flagship', existing.flagship)
      }
    }
  }

  // 5. Showcase Pots (idempotent by symbol; the first one is the flagship).
  const pots: Record<string, string> = freshProgram ? {} : { ...(existing?.pots ?? {}) }
  if (!freshProgram && existing?.flagship && !existing?.assets?.JUP && !pots.SBC) pots.SBC = existing.flagship
  // Recreate any showcase Pot whose mint does not carry the POT… vanity prefix (retire the old one).
  for (const [sym, m] of Object.entries(pots)) {
    if (m.startsWith(INDEX_MINT_PREFIX)) continue
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const old = await (program.account as any).pot.fetchNullable(potPda(new PublicKey(m)))
    if (old && !old.paused) {
      await program.methods.setPotParams({ paused: true, depositCapUsd: null }).accounts({ creator: admin.publicKey, pot: potPda(new PublicKey(m)) }).rpc()
      console.log('paused non-vanity pot', sym, m)
    }
    delete pots[sym]
  }
  for (const p of POTS) {
    if (pots[p.symbol]) continue
    const vanity = takeVanityKeypair() ?? (await grindKeypair(INDEX_MINT_PREFIX, { maxMs: 300_000 }))
    const { indexMint, instructions } = await buildCreatePot(program, admin.publicKey, usdc, {
      name: p.name,
      symbol: p.symbol,
      legs: p.legs.map(([sym, weightBps]) => ({ mint: mints[sym], weightBps })),
      depositCapUsd: 0,
      slippageBps: 100,
      maxTradeBps: p.maxTradeBps ?? 2500,
    }, { indexMint: vanity })
    // ≤3 legs fits one tx; otherwise split (create+2 legs, rest+finalize).
    if (p.legs.length <= 3) {
      await sendAndConfirmTransaction(connection, new Transaction().add(...instructions), [admin, indexMint])
    } else {
      const [create, ...rest] = instructions
      const finalize = rest.pop()!
      await sendAndConfirmTransaction(connection, new Transaction().add(create, ...rest.slice(0, 2)), [admin, indexMint])
      await sendAndConfirmTransaction(connection, new Transaction().add(...rest.slice(2), finalize), [admin])
    }
    pots[p.symbol] = indexMint.publicKey.toBase58()
    console.log('pot', p.symbol, pots[p.symbol])
  }
  const flagship = pots.SBC

  const out = {
    cluster: 'devnet',
    programId: program.programId.toBase58(),
    usdcMint: usdc.toBase58(),
    treasury: admin.publicKey.toBase58(),
    flagship,
    pots,
    assets: Object.fromEntries(
      ASSETS.map((a) => [a.sym, { symbol: a.sym, name: `${a.name} (test)`, mint: mints[a.sym].toBase58(), decimals: a.decimals, feedId: a.feed, category: a.cat }]),
    ),
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  console.log('wrote', OUT)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
