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
import { coingeckoFeedId, LONG_TAIL, MINT_PRICED, PRICE_ORACLE, priceFeedPda, registerFeedSource, updatePriceIxs } from '../src/lib/pot-index/coingecko-oracle.server'
import { GARDEN_DEVNET_ASSETS, GARDEN_DEVNET_POTS } from '../src/lib/garden/devnet-pots'
import { HYBRID_DEVNET_ASSETS, HYBRID_DEVNET_POTS } from '../src/lib/garden/hybrid-devnet'
import { grindKeypair, INDEX_MINT_PREFIX } from '../src/lib/pot-index/vanity'

const RPC = process.env.POT_INDEX_RPC ?? 'https://api.devnet.solana.com'
const BPF_LOADER_UPGRADEABLE = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111')
const programDataPda = (programId: PublicKey) => PublicKey.findProgramAddressSync([programId.toBuffer()], BPF_LOADER_UPGRADEABLE)[0]
const KEYPAIR = process.env.POT_INDEX_ADMIN_KEYPAIR ?? path.join(os.homedir(), '.config/solana/id.json')
const OUT = path.join(__dirname, '../src/lib/pot-index/assets.devnet.json')
// What a run has created so far (mints, Pots): a run cut short by the public RPC's rate limit
// picks up where it stopped. Local only, not committed.
const PROGRESS = path.join(__dirname, '.pot-index-init-progress.json')
/** Devnet's public RPC answers 429 in bursts: wait and try again. */
async function retry<T>(what: string, fn: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (i >= tries || !/429|Too Many Requests|fetch failed|ETIMEDOUT|ECONNRESET|block height exceeded|Blockhash not found/i.test(msg)) throw e
      console.log(`  ${what}: ${msg.slice(0, 60)}… retry ${i} in ${10 * i}s`)
      await new Promise((done) => setTimeout(done, 10_000 * i))
    }
  }
}
// Optional: public key that becomes mint authority of NEW test mints (the web operator).
const MINT_AUTHORITY = process.env.POT_INDEX_MINT_AUTHORITY
// Optional: keypair file of config.oracle_authority. With it that key signs the prices itself and
// the oracle is never handed to the admin. Never printed.
const ORACLE_KEYPAIR = process.env.POT_INDEX_ORACLE_KEYPAIR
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
type Cat = 'crypto' | 'solana' | 'stock' | 'meme' | 'garden'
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
// Long tail and Solana Garden legs: no Pyth feed on the free tier, priced by the CoinGecko oracle.
// The feed id is sha256("coingecko:" + mainnet mint). With the Pro key the price comes from Solana
// DEX pools by mint, without it from the coin id (see coingecko-oracle.server.ts).
const LONG_TAIL_ON = PRICE_ORACLE === 'coingecko' && Boolean(process.env.COINGECKO_PRO_API_KEY)
if (PRICE_ORACLE === 'coingecko') {
  for (const t of LONG_TAIL) ASSETS.push({ sym: t.symbol, name: t.name, decimals: t.decimals, feed: coingeckoFeedId(t.mint), cat: t.symbol === 'JUP' ? 'solana' : 'meme' })
  for (const t of GARDEN_DEVNET_ASSETS) if (!ASSETS.some((a) => a.sym === t.symbol)) ASSETS.push({ sym: t.symbol, name: t.name, decimals: t.decimals, feed: coingeckoFeedId(t.mint), cat: 'garden' })
  for (const t of HYBRID_DEVNET_ASSETS) if (!ASSETS.some((a) => a.sym === t.symbol)) ASSETS.push({ sym: t.symbol, name: t.name, decimals: t.decimals, feed: coingeckoFeedId(t.mint), cat: t.isStock ? 'stock' : 'crypto' })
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
// Solana Garden: one POTFolio per narrative (lib/garden/devnet-pots.ts).
if (PRICE_ORACLE === 'coingecko') for (const p of GARDEN_DEVNET_POTS) if (!POTS.some((x) => x.symbol === p.symbol)) POTS.push({ name: p.name, symbol: p.symbol, legs: p.legs, maxTradeBps: 2500 })
// Hybrid Pots: tokenized stocks next to crypto (lib/garden/hybrid-devnet.ts).
if (PRICE_ORACLE === 'coingecko') for (const p of HYBRID_DEVNET_POTS) if (!POTS.some((x) => x.symbol === p.symbol)) POTS.push({ name: p.name, symbol: p.symbol, legs: p.legs, maxTradeBps: 2500 })

// The registry file may not list these feeds yet (first run, or a fresh program address).
for (const a of ASSETS) if (!a.feed.startsWith('0x') || a.feed.length !== 66) throw new Error(`bad feed id for ${a.sym}`)
if (PRICE_ORACLE === 'coingecko') for (const a of ASSETS) if (!MINT_PRICED.some((t) => coingeckoFeedId(t.mint) === a.feed.toLowerCase())) registerFeedSource(a.feed, a.sym)

async function main() {
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR, 'utf8'))))
  const oracle = ORACLE_KEYPAIR ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(ORACLE_KEYPAIR, 'utf8')))) : admin
  const connection = new Connection(RPC, 'confirmed')
  const wallet = new Wallet(admin)
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' })
  const program = new Program(idl as Idl, provider)
  console.log('admin', admin.publicKey.toBase58(), 'program', program.programId.toBase58())

  const existing = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null
  // A registry written for another program address (a fresh deployment): keep its mints, not its Pots.
  const freshProgram = Boolean(existing) && existing.programId !== program.programId.toBase58()

  const saved = fs.existsSync(PROGRESS) ? JSON.parse(fs.readFileSync(PROGRESS, 'utf8')) : null
  const progress: { programId: string; mints: Record<string, string>; pots: Record<string, string> } =
    saved?.programId === program.programId.toBase58() ? saved : { programId: program.programId.toBase58(), mints: {}, pots: {} }
  const saveProgress = () => fs.writeFileSync(PROGRESS, JSON.stringify(progress, null, 2))

  // 1. Mints (reuse if the file already has them).
  const mk = async (sym: string, decimals: number) => {
    if (existing?.assets?.[sym]?.mint) return new PublicKey(existing.assets[sym].mint)
    if (progress.mints[sym]) return new PublicKey(progress.mints[sym])
    if (sym === 'USDC' && existing?.usdcMint && existing.usdcMint !== SystemProgram.programId.toBase58()) {
      return new PublicKey(existing.usdcMint)
    }
    // New test mints belong to the operator when it is named: on devnet the operator fills trades by minting.
    const m = await retry(`mint ${sym}`, () => createMint(connection, admin, MINT_AUTHORITY ? new PublicKey(MINT_AUTHORITY) : admin.publicKey, null, decimals))
    progress.mints[sym] = m.toBase58()
    saveProgress()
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
    if (c.oracleAuthority.equals(oracle.publicKey)) {
      console.log('prices written by the oracle authority', oracle.publicKey.toBase58())
    } else if (ORACLE_KEYPAIR) {
      throw new Error('POT_INDEX_ORACLE_KEYPAIR is not config.oracle_authority')
    } else {
      await program.methods.setOracle(admin.publicKey, c.oracleConfBps || 50).accounts({ admin: admin.publicKey, config: configPda() }).rpc()
      console.log('oracle authority: admin (for registration)')
    }
  }

  // 3. Assets. An asset whose price the oracle refuses to sign (CoinGecko and Jupiter too far apart)
  // is left out, with every Pot that holds it: the sanity check is never bypassed here.
  const refused = new Set<string>()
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
      try {
        await retry(`register ${a.sym}`, async () => {
          const price = await updatePriceIxs(program, connection, oracle.publicKey, [a.feed])
          return sendAndConfirmTransaction(connection, new Transaction().add(...price, await registerIx(priceFeedPda(a.feed))), oracle.publicKey.equals(admin.publicKey) ? [admin] : [admin, oracle])
        })
      } catch (e) {
        if (!/price sources disagree/.test(String(e))) throw e
        refused.add(a.sym)
        console.log('NOT registered', a.sym, '(price refused by the oracle sanity check)')
        continue
      }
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
  // The admin holds an inventory only of mints it can mint. With the operator as mint authority
  // (POT_INDEX_MINT_AUTHORITY) the operator mints what a trade needs, and the admin holds nothing.
  const adminMints = !MINT_AUTHORITY || MINT_AUTHORITY === admin.publicKey.toBase58()
  for (const [mint, amt] of adminMints ? inventory : []) {
    const acc = await retry('inventory', () => getOrCreateAssociatedTokenAccount(connection, admin, mint, admin.publicKey))
    // Mints reused from an earlier deployment may have another mint authority (the operator): skip.
    if (acc.amount === 0n) await mintTo(connection, admin, mint, acc.address, admin, amt).catch((e) => console.log('skip mintTo', mint.toBase58(), String(e).slice(0, 80)))
  }

  // Hand the oracle to the web operator, which writes prices with each transaction.
  if (PRICE_ORACLE === 'coingecko') {
    const writer = process.env.POT_INDEX_ORACLE_AUTHORITY
    if (ORACLE_KEYPAIR) {
      // The oracle authority signed its own prices: nothing to hand over.
    } else if (!writer) {
      console.log('POT_INDEX_ORACLE_AUTHORITY not set: the oracle authority stays the admin; hand it over with pot-index-set-oracle.ts')
    } else if (!new PublicKey(writer).equals(admin.publicKey)) {
      await program.methods.setOracle(new PublicKey(writer), 50).accounts({ admin: admin.publicKey, config: configPda() }).rpc()
      console.log('oracle authority set to', writer)
    }
  }

  // Retire the v1 flagship (JUP leg, not priceable on the free Pyth tier): disable the asset, pause the Pot.
  // v1.x registries only (opt-in): since the CoinGecko oracle, JUP is a live asset of the Garden Pots.
  if (process.env.POT_INDEX_RETIRE_V1 === '1' && existing?.assets?.JUP?.mint) {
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
  const pots: Record<string, string> = freshProgram ? { ...progress.pots } : { ...(existing?.pots ?? {}), ...(existing?.garden ? Object.fromEntries(GARDEN_DEVNET_POTS.filter((g) => existing.garden[g.gardenId]).map((g) => [g.symbol, existing.garden[g.gardenId]])) : {}), ...(existing?.hybrid ? Object.fromEntries(HYBRID_DEVNET_POTS.filter((h) => existing.hybrid[h.hybridId]).map((h) => [h.symbol, existing.hybrid[h.hybridId]])) : {}), ...progress.pots }
  if (!freshProgram && existing?.flagship && !existing?.assets?.JUP && !pots.SBC) pots.SBC = existing.flagship
  // Recreate any showcase Pot whose mint does not carry the POT… vanity prefix (retire the old one).
  for (const [sym, m] of Object.entries(pots)) {
    // Opt-in: without it a rerun leaves the existing Pots alone, whatever their address looks like.
    if (process.env.POT_INDEX_RECREATE_NON_VANITY !== '1') break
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
    const missing = p.legs.map(([sym]) => sym).filter((sym) => refused.has(sym))
    if (missing.length) {
      console.log('pot', p.symbol, 'NOT created: no price for', missing.join(', '))
      continue
    }
    const vanity = takeVanityKeypair() ?? (await grindKeypair(INDEX_MINT_PREFIX, { maxMs: Number(process.env.POT_INDEX_VANITY_MS ?? 300_000) }))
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
      await retry(`pot ${p.symbol}`, () => sendAndConfirmTransaction(connection, new Transaction().add(...instructions), [admin, indexMint]))
    } else {
      const [create, ...rest] = instructions
      const finalize = rest.pop()!
      await retry(`pot ${p.symbol} 1/2`, () => sendAndConfirmTransaction(connection, new Transaction().add(create, ...rest.slice(0, 2)), [admin, indexMint]))
      await retry(`pot ${p.symbol} 2/2`, () => sendAndConfirmTransaction(connection, new Transaction().add(...rest.slice(2), finalize), [admin]))
    }
    pots[p.symbol] = indexMint.publicKey.toBase58()
    progress.pots[p.symbol] = pots[p.symbol]
    saveProgress()
    console.log('pot', p.symbol, pots[p.symbol])
  }
  const flagship = pots.SBC

  const out = {
    cluster: 'devnet',
    programId: program.programId.toBase58(),
    usdcMint: usdc.toBase58(),
    treasury: admin.publicKey.toBase58(),
    flagship,
    pots: Object.fromEntries(Object.entries(pots).filter(([sym]) => !GARDEN_DEVNET_POTS.some((g) => g.symbol === sym) && !HYBRID_DEVNET_POTS.some((h) => h.symbol === sym))),
    // Solana Garden narrative id → its POTFolio index mint.
    garden: Object.fromEntries(GARDEN_DEVNET_POTS.filter((p) => pots[p.symbol]).map((p) => [p.gardenId, pots[p.symbol]])),
    // Hybrid Pot id → its POTFolio index mint.
    hybrid: Object.fromEntries(HYBRID_DEVNET_POTS.filter((p) => pots[p.symbol]).map((p) => [p.hybridId, pots[p.symbol]])),
    assets: Object.fromEntries(
      ASSETS.filter((a) => !refused.has(a.sym)).map((a) => [a.sym, { symbol: a.sym, name: `${a.name} (test)`, mint: mints[a.sym].toBase58(), decimals: a.decimals, feedId: a.feed, category: a.cat }]),
    ),
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  // Keep the progress (the mint of a refused asset) for the next run.
  if (!refused.size) fs.rmSync(PROGRESS, { force: true })
  console.log('wrote', OUT)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
