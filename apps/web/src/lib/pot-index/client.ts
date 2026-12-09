/**
 * pot_index client — PotBot Portfolios (Crypto World's Fair 2026).
 *
 * Thin, explicit wrapper over the Anchor program: PDAs, account reads, instruction builders.
 * Transactions that need prices post fresh Pyth updates in the same transaction (see pyth-post.ts).
 */
import { AnchorProvider, BN, EventParser, Program, type Idl, type Wallet } from '@coral-xyz/anchor'
import {
  SYSVAR_RENT_PUBKEY,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
} from '@solana/web3.js'
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  getPausableConfig,
  getTransferHook,
  unpackAccount,
  unpackMint,
} from '@solana/spl-token'
import idl from './idl.json'
import { grindKeypair, INDEX_MINT_PREFIX } from './vanity'

export const POT_INDEX_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_POT_INDEX_PROGRAM_ID ?? (idl as { address: string }).address,
)

export const CONFIG_SEED = Buffer.from('config')
export const ASSET_SEED = Buffer.from('asset')
export const POT_SEED = Buffer.from('pot')
export const CLAIM_SEED = Buffer.from('claim')
export const CASH_LEG = 255

import { ENTRY_FEE_BPS, EXIT_FEE_BPS } from './fees'
export { ENTRY_FEE_BPS, EXIT_FEE_BPS }
/** Conversion fee on exit-to-USDC sales, to the protocol treasury. */
export const CONVERSION_FEE_BPS = 10
export const INDEX_DECIMALS = 6
export const MIN_DEPOSIT_USDC = 1

/** Registered asset as the UI knows it (mirrors on-chain AssetConfig + display data). */
export interface AssetInfo {
  symbol: string
  name: string
  mint: string
  decimals: number
  feedId: string // 0x-prefixed Pyth feed id
  logo?: string
  category?: 'crypto' | 'solana' | 'stock' | 'meme' | 'garden'
}

export interface LegView {
  mint: PublicKey
  vault: PublicKey
  feedId: string
  weightBps: number
  decimals: number
  /** SPL Token or Token-2022 (tokenized stocks). Filled by fetchPot / fetchAllPots from the mint's owner. */
  tokenProgram: PublicKey
  /** Tokens still in the vault but owed to holders through claims (issuer pause / freeze). */
  claimed: number
}

export interface PotView {
  address: PublicKey
  creator: PublicKey
  indexMint: PublicKey
  cashVault: PublicKey
  name: string
  symbol: string
  legs: LegView[]
  finalized: boolean
  paused: boolean
  depositCapUsd: number // micro-USD
  slippageBps: number
  maxTradeBps: number
  totalDepositsUsd: number
  createdAt: number
}

export function configPda(): PublicKey {
  return PublicKey.findProgramAddressSync([CONFIG_SEED], POT_INDEX_PROGRAM_ID)[0]
}
export function assetPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([ASSET_SEED, mint.toBuffer()], POT_INDEX_PROGRAM_ID)[0]
}
export function potPda(indexMint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([POT_SEED, indexMint.toBuffer()], POT_INDEX_PROGRAM_ID)[0]
}
export function ata(owner: PublicKey, mint: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(mint, owner, true)
}
/** Associated account for a leg, under the leg's own token program. */
export function legAta(owner: PublicKey, leg: Pick<LegView, 'mint' | 'tokenProgram'>): PublicKey {
  return getAssociatedTokenAddressSync(leg.mint, owner, true, leg.tokenProgram)
}
export function createLegAtaIx(payer: PublicKey, owner: PublicKey, leg: Pick<LegView, 'mint' | 'tokenProgram'>) {
  return createAssociatedTokenAccountIdempotentInstruction(payer, legAta(owner, leg), owner, leg.mint, leg.tokenProgram)
}
export function claimPda(pot: PublicKey, owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([CLAIM_SEED, pot.toBuffer(), owner.toBuffer(), mint.toBuffer()], POT_INDEX_PROGRAM_ID)[0]
}
/** Token-2022 must be in a transaction that moves any Token-2022 leg; null otherwise. */
export function token2022For(pot: PotView): PublicKey | null {
  return pot.legs.some((l) => l.tokenProgram.equals(TOKEN_2022_PROGRAM_ID)) ? TOKEN_2022_PROGRAM_ID : null
}

export function feedIdToBytes(hex: string): number[] {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex
  return Array.from(Buffer.from(clean, 'hex'))
}
export function bytesToFeedId(bytes: number[] | Uint8Array): string {
  return '0x' + Buffer.from(bytes).toString('hex')
}

/** Read-only program (no signer) for fetching accounts. */
export function readonlyProgram(connection: Connection): Program {
  const dummy: Wallet = {
    publicKey: PublicKey.default,
    signTransaction: async <T,>(t: T) => t,
    signAllTransactions: async <T,>(t: T) => t,
  } as unknown as Wallet
  const provider = new AnchorProvider(connection, dummy, { commitment: 'confirmed' })
  return new Program(idl as Idl, provider)
}

export function makePotIndexProgram(connection: Connection, wallet: Wallet): Program {
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' })
  return new Program(idl as Idl, provider)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toPotView(address: PublicKey, a: any): PotView {
  return {
    address,
    creator: a.creator,
    indexMint: a.indexMint,
    cashVault: a.cashVault,
    name: a.name,
    symbol: a.symbol,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    legs: (a.legs as any[]).map((l) => ({
      mint: l.mint,
      vault: l.vault,
      feedId: bytesToFeedId(l.feedId),
      weightBps: l.weightBps,
      decimals: l.decimals,
      tokenProgram: TOKEN_PROGRAM_ID,
      claimed: Number(l.claimed ?? 0),
    })),
    finalized: a.finalized,
    paused: a.paused,
    depositCapUsd: Number(a.depositCapUsd),
    slippageBps: a.slippageBps,
    maxTradeBps: a.maxTradeBps,
    totalDepositsUsd: Number(a.totalDepositsUsd),
    createdAt: Number(a.createdAt),
  }
}

export async function fetchPot(connection: Connection, indexMint: PublicKey): Promise<PotView | null> {
  const program = readonlyProgram(connection)
  const address = potPda(indexMint)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const acc = await (program.account as any).pot.fetchNullable(address)
  if (!acc) return null
  const [pot] = await withLegPrograms(connection, [toPotView(address, acc)])
  return pot
}

/** Fill every leg's token program from its mint's owner (one RPC call for all Pots). */
export async function withLegPrograms(connection: Connection, pots: PotView[]): Promise<PotView[]> {
  const mints = Array.from(new Set(pots.flatMap((p) => p.legs.map((l) => l.mint.toBase58()))))
  if (!mints.length) return pots
  const infos: (import('@solana/web3.js').AccountInfo<Buffer> | null)[] = []
  for (let i = 0; i < mints.length; i += 100) {
    infos.push(...(await connection.getMultipleAccountsInfo(mints.slice(i, i + 100).map((m) => new PublicKey(m)))))
  }
  const owner = new Map(mints.map((m, i) => [m, infos[i]?.owner ?? TOKEN_PROGRAM_ID]))
  for (const p of pots) for (const l of p.legs) l.tokenProgram = owner.get(l.mint.toBase58()) ?? TOKEN_PROGRAM_ID
  return pots
}

/**
 * Claim accounts an in-kind exit needs right now, in leg order: one for every leg the issuer has
 * made immovable (Token-2022 pause, a switched-on transfer hook, a frozen vault or holder account).
 * The program turns that leg's share into a claim; `buildClaimLeg` pays it once the leg moves.
 */
export async function blockedLegClaims(connection: Connection, pot: PotView, user: PublicKey): Promise<PublicKey[]> {
  const keys = pot.legs.flatMap((l) => [l.mint, l.vault, legAta(user, l)])
  const infos = await connection.getMultipleAccountsInfo(keys)
  const claims: PublicKey[] = []
  pot.legs.forEach((l, i) => {
    const [mintInfo, vaultInfo, userInfo] = [infos[i * 3], infos[i * 3 + 1], infos[i * 3 + 2]]
    let blocked = false
    if (vaultInfo && unpackAccount(l.vault, vaultInfo, l.tokenProgram).isFrozen) blocked = true
    if (userInfo && userInfo.owner.equals(l.tokenProgram) && unpackAccount(legAta(user, l), userInfo, l.tokenProgram).isFrozen) blocked = true
    if (mintInfo && l.tokenProgram.equals(TOKEN_2022_PROGRAM_ID)) {
      const mint = unpackMint(l.mint, mintInfo, TOKEN_2022_PROGRAM_ID)
      if (getPausableConfig(mint)?.paused) blocked = true
      const hook = getTransferHook(mint)
      if (hook && !hook.programId.equals(PublicKey.default)) blocked = true
    }
    if (blocked) claims.push(claimPda(pot.address, user, l.mint))
  })
  return claims
}

export async function fetchAllPots(connection: Connection): Promise<PotView[]> {
  const program = readonlyProgram(connection)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const all = await (program.account as any).pot.all()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // Finalized, non-paused Pots. Paused (retired) Pots stay reachable by direct link so holders can still exit.
  // getProgramAccounts returns accounts in no particular order; sort so every refetch yields the same list.
  const pots: PotView[] = all
    .map((x: any) => toPotView(x.publicKey, x.account))
    .filter((p: PotView) => p.finalized && !p.paused)
    .sort((a: PotView, b: PotView) => b.createdAt - a.createdAt || a.address.toBase58().localeCompare(b.address.toBase58()))
  return withLegPrograms(connection, pots)
}

export async function fetchConfig(connection: Connection) {
  const program = readonlyProgram(connection)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (program.account as any).config.fetchNullable(configPda())
}

/** Balances of many Pots with one `getMultipleAccounts` call per 100 accounts, keyed by Pot address. */
export async function fetchPotsBalances(connection: Connection, pots: PotView[]) {
  const keys = pots.flatMap((p) => [p.cashVault, ...p.legs.map((l) => l.vault), p.indexMint])
  const infos: Awaited<ReturnType<Connection['getMultipleAccountsInfo']>> = []
  for (let i = 0; i < keys.length; i += 100) infos.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 100))))
  const tokenAmount = (data: Buffer | null) => (data ? Number(data.readBigUInt64LE(64)) : 0)
  const out: Record<string, { cash: number; legs: number[]; supply: number }> = {}
  let at = 0
  for (const p of pots) {
    const cash = tokenAmount(infos[at]?.data ?? null)
    const legs = p.legs.map((_, i) => tokenAmount(infos[at + 1 + i]?.data ?? null))
    const mintData = infos[at + 1 + p.legs.length]?.data
    out[p.address.toBase58()] = { cash, legs, supply: mintData ? Number(mintData.readBigUInt64LE(36)) : 0 }
    at += p.legs.length + 2
  }
  return out
}

/** Balances of every leg + cash + index supply, in base units. */
export async function fetchPotBalances(connection: Connection, pot: PotView) {
  const keys = [pot.cashVault, ...pot.legs.map((l) => l.vault), pot.indexMint]
  const infos = await connection.getMultipleAccountsInfo(keys)
  const tokenAmount = (data: Buffer | null) => (data ? Number(data.readBigUInt64LE(64)) : 0)
  const cash = tokenAmount(infos[0]?.data ?? null)
  const legs = pot.legs.map((_, i) => tokenAmount(infos[i + 1]?.data ?? null))
  const mintData = infos[infos.length - 1]?.data
  const supply = mintData ? Number(mintData.readBigUInt64LE(36)) : 0
  return { cash, legs, supply }
}

/** NAV in USD from client-side prices (display only; the program re-prices on-chain). */
export function navUsd(pot: PotView, bal: { cash: number; legs: number[] }, prices: Record<string, number>): number {
  let nav = bal.cash / 1e6
  pot.legs.forEach((l, i) => {
    const p = prices[l.mint.toBase58()] ?? 0
    nav += (bal.legs[i] / 10 ** l.decimals) * p
  })
  return nav
}

// ---------------------------------------------------------------------------
// Instruction builders
// ---------------------------------------------------------------------------

export interface CreatePotArgs {
  name: string
  symbol: string
  legs: { mint: PublicKey; weightBps: number }[]
  depositCapUsd?: number // whole USD, 0 = none
  slippageBps?: number
  maxTradeBps?: number
  /** Progress callback while grinding the POT… vanity mint (browser only). */
  onGrind?: (tries: number) => void
}

/**
 * Build the instructions to create a Pot. Returns the index mint keypair (must co-sign) and the
 * instruction list: create_pot, add_leg × n, finalize_pot. Fits one transaction for ≤ 3 legs;
 * callers chunk with `chunkInstructions` otherwise.
 */
export async function buildCreatePot(
  program: Program,
  creator: PublicKey,
  usdcMint: PublicKey,
  args: CreatePotArgs,
  opts: { indexMint?: Keypair; onGrind?: (tries: number) => void } = {},
): Promise<{ indexMint: Keypair; instructions: TransactionInstruction[] }> {
  // Vanity mint: every POTfolio token address starts with "Pot".
  const indexMint = opts.indexMint ?? (await grindKeypair(INDEX_MINT_PREFIX, { onProgress: opts.onGrind }))
  const pot = potPda(indexMint.publicKey)
  const sum = args.legs.reduce((s, l) => s + l.weightBps, 0)
  if (sum !== 10_000) throw new Error('weights must sum to 10000 bps')

  const create = await program.methods
    .createPot({
      name: args.name,
      symbol: args.symbol,
      depositCapUsd: new BN(Math.round((args.depositCapUsd ?? 0) * 1e6)),
      slippageBps: args.slippageBps ?? 100,
      maxTradeBps: args.maxTradeBps ?? 1000,
    })
    .accounts({
      creator,
      config: configPda(),
      indexMint: indexMint.publicKey,
      pot,
      usdcMint,
      cashVault: ata(pot, usdcMint),
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction()

  const mintInfos = await program.provider.connection.getMultipleAccountsInfo(args.legs.map((l) => l.mint))
  const legs = await Promise.all(
    args.legs.map((l, i) =>
      program.methods
        .addLeg(l.weightBps)
        .accounts({
          creator,
          pot,
          asset: assetPda(l.mint),
          mint: l.mint,
          vault: legAta(pot, { mint: l.mint, tokenProgram: mintInfos[i]?.owner ?? TOKEN_PROGRAM_ID }),
          tokenProgram: mintInfos[i]?.owner ?? TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction(),
    ),
  )
  const finalize = await program.methods.finalizePot().accounts({ creator, pot }).instruction()
  return { indexMint, instructions: [create, ...legs, finalize] }
}

export const TOKEN_METADATA_PROGRAM_ID = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
export function metadataPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    TOKEN_METADATA_PROGRAM_ID,
  )[0]
}

/** Creator-only: attach Metaplex metadata (name/symbol from the Pot, `uri` → JSON with the logo). */
export async function buildSetIndexMetadata(program: Program, creator: PublicKey, indexMint: PublicKey, uri: string) {
  return program.methods
    .setIndexMetadata(uri)
    .accounts({
      creator,
      pot: potPda(indexMint),
      indexMint,
      metadata: metadataPda(indexMint),
      tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .instruction()
}

/** Creator-only: repoint the index token's metadata URI (logo, description, thesis). */
export async function buildUpdateIndexMetadata(program: Program, creator: PublicKey, indexMint: PublicKey, uri: string) {
  return program.methods
    .updateIndexMetadata(uri)
    .accounts({
      creator,
      pot: potPda(indexMint),
      metadata: metadataPda(indexMint),
      tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
    })
    .instruction()
}

export interface DepositArgs {
  pot: PotView
  user: PublicKey
  usdcMint: PublicKey
  treasury: PublicKey
  amountUsdc: number // whole USDC
  minSharesOut?: number // base units
  referrer?: PublicKey | null
  /** Pyth price update account per leg, in leg order (from pyth-post.ts). */
  priceUpdates: PublicKey[]
}

export async function buildDeposit(program: Program, a: DepositArgs): Promise<TransactionInstruction[]> {
  const { pot, user, usdcMint } = a
  const pre: TransactionInstruction[] = [
    createAssociatedTokenAccountIdempotentInstruction(user, ata(user, pot.indexMint), user, pot.indexMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(pot.creator, usdcMint), pot.creator, usdcMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(a.treasury, usdcMint), a.treasury, usdcMint),
  ]
  if (a.referrer) {
    pre.push(createAssociatedTokenAccountIdempotentInstruction(user, ata(a.referrer, usdcMint), a.referrer, usdcMint))
  }
  const remaining = pot.legs.flatMap((l, i) => [
    { pubkey: l.vault, isWritable: false, isSigner: false },
    { pubkey: a.priceUpdates[i], isWritable: false, isSigner: false },
    { pubkey: l.mint, isWritable: false, isSigner: false },
  ])
  const ix = await program.methods
    .deposit(new BN(Math.round(a.amountUsdc * 1e6)), new BN(a.minSharesOut ?? 0))
    .accounts({
      user,
      config: configPda(),
      pot: pot.address,
      indexMint: pot.indexMint,
      userIndexAta: ata(user, pot.indexMint),
      usdcMint,
      userUsdc: ata(user, usdcMint),
      cashVault: pot.cashVault,
      creatorUsdc: ata(pot.creator, usdcMint),
      protocolUsdc: ata(a.treasury, usdcMint),
      referrerUsdc: a.referrer ? ata(a.referrer, usdcMint) : null,
      tokenProgram: TOKEN_PROGRAM_ID,
    } as never)
    .remainingAccounts(remaining)
    .instruction()
  return [...pre, ix]
}

export interface ExitArgs {
  pot: PotView
  user: PublicKey
  usdcMint: PublicKey
  shares: number // base units
  minUsdcOut?: number
  /** From `blockedLegClaims`: one claim account per blocked leg, in leg order. */
  claims?: PublicKey[]
}

export async function buildExit(program: Program, a: ExitArgs): Promise<TransactionInstruction[]> {
  const { pot, user, usdcMint } = a
  const pre: TransactionInstruction[] = [
    createAssociatedTokenAccountIdempotentInstruction(user, ata(user, usdcMint), user, usdcMint),
    ...pot.legs.map((l) => createLegAtaIx(user, user, l)),
  ]
  const remaining = pot.legs.flatMap((l) => [
    { pubkey: l.vault, isWritable: true, isSigner: false },
    { pubkey: legAta(user, l), isWritable: true, isSigner: false },
    { pubkey: l.mint, isWritable: false, isSigner: false },
  ])
  const ix = await program.methods
    .exit(new BN(a.shares), new BN(a.minUsdcOut ?? 0))
    .accounts({
      user,
      pot: pot.address,
      indexMint: pot.indexMint,
      userIndexAta: ata(user, pot.indexMint),
      usdcMint,
      cashVault: pot.cashVault,
      userUsdc: ata(user, usdcMint),
      tokenProgram: TOKEN_PROGRAM_ID,
      token2022Program: token2022For(pot),
      systemProgram: SystemProgram.programId,
    } as never)
    .remainingAccounts([...remaining, ...(a.claims ?? []).map((c) => ({ pubkey: c, isWritable: true, isSigner: false }))])
    .instruction()
  return [...pre, ix]
}

/** Pay out a claim on a leg once the issuer has unpaused / unfrozen it. */
export async function buildClaimLeg(program: Program, pot: PotView, user: PublicKey, mint: PublicKey) {
  const leg = pot.legs.find((l) => l.mint.equals(mint))
  if (!leg) throw new Error('not a leg of this Pot')
  return [
    createLegAtaIx(user, user, leg),
    await program.methods
      .claimLeg()
      .accounts({
        user,
        pot: pot.address,
        claim: claimPda(pot.address, user, mint),
        mint,
        vault: leg.vault,
        userAta: legAta(user, leg),
        tokenProgram: leg.tokenProgram,
      } as never)
      .instruction(),
  ]
}

export interface ExitUsdcArgs {
  pot: PotView
  user: PublicKey
  usdcMint: PublicKey
  treasury: PublicKey
  shares: number // base units (6 dec)
  minUsdcOut?: number // base units, net of fees
  priceUpdates: PublicKey[]
}

/**
 * Exit straight to USDC: `open` burns, pays the cash share, hands every leg to the user's own
 * accounts and records the minimum USDC the sale must produce; the caller inserts the sale
 * instructions (Jupiter on mainnet, the devnet market maker here); `close` enforces the minimum
 * and takes the 0.10% conversion fee. Both must sit in the same transaction, open first.
 */
export async function buildExitUsdcPair(program: Program, a: ExitUsdcArgs) {
  const { pot, user, usdcMint } = a
  const pre: TransactionInstruction[] = [
    createAssociatedTokenAccountIdempotentInstruction(user, ata(user, usdcMint), user, usdcMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(a.treasury, usdcMint), a.treasury, usdcMint),
    ...pot.legs.map((l) => createLegAtaIx(user, user, l)),
  ]
  const remaining = pot.legs.flatMap((l, i) => [
    { pubkey: l.vault, isWritable: true, isSigner: false },
    { pubkey: a.priceUpdates[i], isWritable: false, isSigner: false },
    { pubkey: legAta(user, l), isWritable: true, isSigner: false },
    { pubkey: l.mint, isWritable: false, isSigner: false },
  ])
  const open = await program.methods
    .exitUsdcOpen(new BN(a.shares), new BN(a.minUsdcOut ?? 0))
    .accounts({
      user,
      config: configPda(),
      pot: pot.address,
      indexMint: pot.indexMint,
      userIndexAta: ata(user, pot.indexMint),
      usdcMint,
      cashVault: pot.cashVault,
      userUsdc: ata(user, usdcMint),
      tokenProgram: TOKEN_PROGRAM_ID,
      token2022Program: token2022For(pot),
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    } as never)
    .remainingAccounts(remaining)
    .instruction()
  const close = await program.methods
    .exitUsdcClose()
    .accounts({
      user,
      config: configPda(),
      pot: pot.address,
      usdcMint,
      userUsdc: ata(user, usdcMint),
      protocolUsdc: ata(a.treasury, usdcMint),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction()
  return { pre, open, close }
}

export interface ExitAssetArgs {
  pot: PotView
  user: PublicKey
  usdcMint: PublicKey
  treasury: PublicKey
  /** Allowlisted payout asset: wSOL (native mint) on mainnet, the test SOL mint on devnet. */
  payoutMint: PublicKey
  /** Pyth price account for the payout asset's feed. */
  payoutPriceUpdate: PublicKey
  shares: number // base units (6 dec)
  minOut?: number // payout base units the holder wants in total, net of fees
  priceUpdates: PublicKey[]
}

/**
 * Exit straight into one asset (SOL): like `buildExitUsdcPair`, but `close` checks the payout
 * account and takes the 0.10% fee in the payout asset. The caller inserts the sale of the cash
 * share and of every leg that is not the payout asset between `open` and `close`. A leg that is the
 * payout asset is paid in kind into the payout account and is not sold. On mainnet with wSOL, add
 * a `closeAccount` on the holder's wSOL account after `close` to unwrap to native SOL.
 */
export async function buildExitAssetPair(program: Program, a: ExitAssetArgs) {
  const { pot, user, usdcMint, payoutMint } = a
  const userPayout = ata(user, payoutMint)
  const pre: TransactionInstruction[] = [
    createAssociatedTokenAccountIdempotentInstruction(user, ata(user, usdcMint), user, usdcMint),
    createAssociatedTokenAccountIdempotentInstruction(user, userPayout, user, payoutMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(a.treasury, payoutMint), a.treasury, payoutMint),
    ...pot.legs
      .filter((l) => !l.mint.equals(payoutMint))
      .map((l) => createLegAtaIx(user, user, l)),
  ]
  const remaining = pot.legs.flatMap((l, i) => [
    { pubkey: l.vault, isWritable: true, isSigner: false },
    { pubkey: a.priceUpdates[i], isWritable: false, isSigner: false },
    { pubkey: legAta(user, l), isWritable: true, isSigner: false },
    { pubkey: l.mint, isWritable: false, isSigner: false },
  ])
  const open = await program.methods
    .exitAssetOpen(new BN(a.shares), new BN(a.minOut ?? 0))
    .accounts({
      user,
      config: configPda(),
      pot: pot.address,
      indexMint: pot.indexMint,
      userIndexAta: ata(user, pot.indexMint),
      usdcMint,
      cashVault: pot.cashVault,
      userUsdc: ata(user, usdcMint),
      payoutAsset: assetPda(payoutMint),
      payoutMint,
      payoutPriceUpdate: a.payoutPriceUpdate,
      userPayout,
      tokenProgram: TOKEN_PROGRAM_ID,
      token2022Program: token2022For(pot),
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    } as never)
    .remainingAccounts(remaining)
    .instruction()
  const close = await program.methods
    .exitAssetClose()
    .accounts({
      user,
      config: configPda(),
      pot: pot.address,
      payoutMint,
      userPayout,
      protocolPayout: ata(a.treasury, payoutMint),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction()
  return { pre, open, close }
}

export interface RebalanceArgs {
  pot: PotView
  keeper: PublicKey
  usdcMint: PublicKey
  legOut: number // index or CASH_LEG
  legIn: number
  amountOut: number // base units of the sold leg
  priceUpdates: PublicKey[]
}

/** open + close pair; the caller inserts the swap instruction(s) between them. */
export async function buildRebalancePair(program: Program, a: RebalanceArgs) {
  const { pot, keeper, usdcMint } = a
  const outLeg = a.legOut === CASH_LEG ? { mint: usdcMint, tokenProgram: TOKEN_PROGRAM_ID } : pot.legs[a.legOut]
  const outMint = outLeg.mint
  const outVault = a.legOut === CASH_LEG ? pot.cashVault : pot.legs[a.legOut].vault
  const inVault = pot.legs[a.legIn].vault
  const remaining = pot.legs.flatMap((l, i) => [
    { pubkey: l.vault, isWritable: false, isSigner: false },
    { pubkey: a.priceUpdates[i], isWritable: false, isSigner: false },
    { pubkey: l.mint, isWritable: false, isSigner: false },
  ])
  const open = await program.methods
    .rebalanceOpen(a.legOut, a.legIn, new BN(a.amountOut))
    .accounts({
      keeper,
      config: configPda(),
      pot: pot.address,
      cashVault: pot.cashVault,
      outVault,
      outMint,
      keeperOutAta: legAta(keeper, outLeg),
      inVault,
      tokenProgram: TOKEN_PROGRAM_ID,
      token2022Program: outLeg.tokenProgram.equals(TOKEN_2022_PROGRAM_ID) ? TOKEN_2022_PROGRAM_ID : null,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    } as never)
    .remainingAccounts(remaining)
    .instruction()
  const close = await program.methods
    .rebalanceClose()
    .accounts({ keeper, pot: pot.address, inVault })
    .instruction()
  return { open, close }
}

/** Estimate shares for a deposit (mirrors on-chain math; display only). */
export function estimateShares(amountUsdc: number, navUsd: number, supplyBase: number): number {
  const net = amountUsdc * (1 - ENTRY_FEE_BPS / 10_000) * 1e6
  const vs = 1_000_000
  return Math.floor((net * (supplyBase + vs)) / (navUsd * 1e6 + vs))
}

// ---------------------------------------------------------------------------
// Activity feed (program events parsed from transaction logs)
// ---------------------------------------------------------------------------

export type PotEvent =
  | { kind: 'deposit'; sig: string; time: number | null; user: string; amountUsdc: number; feeUsdc: number; shares: number }
  | { kind: 'exit'; sig: string; time: number | null; user: string; shares: number; usdcOut: number; toUsdc?: boolean }
  | { kind: 'rebalance'; sig: string; time: number | null; keeper: string; legOut: number; legIn: number; amountOut: number; received: number }
  | { kind: 'created'; sig: string; time: number | null }

/** Last `limit` events for a Pot, newest first. Reads the Pot account's transaction history. */
export async function fetchPotActivity(connection: Connection, pot: PotView, limit = 20): Promise<PotEvent[]> {
  const sigs = await connection.getSignaturesForAddress(pot.address, { limit }, 'confirmed')
  if (sigs.length === 0) return []
  // Public RPCs rate-limit big batches: fetch in chunks of 10.
  const txs: Awaited<ReturnType<Connection['getParsedTransactions']>> = []
  for (let i = 0; i < sigs.length; i += 10) {
    const chunk = await connection.getParsedTransactions(
      sigs.slice(i, i + 10).map((s) => s.signature),
      { maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
    )
    txs.push(...chunk)
  }
  const program = readonlyProgram(connection)
  const parser = new EventParser(program.programId, program.coder)
  const out: PotEvent[] = []
  // Batched RPC responses can come back in a different order than requested: take the signature
  // and time from the transaction itself, never from the index.
  txs.forEach((tx, i) => {
    if (!tx || tx.meta?.err || !tx.meta?.logMessages) return
    const sig = tx.transaction.signatures[0] ?? sigs[i].signature
    const time = tx.blockTime ?? null
    let opened: { keeper: string; legOut: number; legIn: number; amountOut: number } | null = null
    let exitUsdc: { user: string; shares: number; cashOut: number } | null = null
    let any = false
    for (const ev of parser.parseLogs(tx.meta.logMessages)) {
      any = true
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d = ev.data as any
      const name = ev.name.toLowerCase() // anchor 0.30 returns camelCase ('deposited', 'rebalanceOpened')
      if (name === 'deposited') {
        out.push({ kind: 'deposit', sig, time, user: d.user.toBase58(), amountUsdc: Number(d.amountUsdc) / 1e6, feeUsdc: Number(d.feeUsdc) / 1e6, shares: Number(d.shares) / 1e6 })
      } else if (name === 'exited') {
        out.push({ kind: 'exit', sig, time, user: d.user.toBase58(), shares: Number(d.shares) / 1e6, usdcOut: Number(d.usdcOut) / 1e6 })
      } else if (name === 'exitusdcopened') {
        exitUsdc = { user: d.user.toBase58(), shares: Number(d.shares) / 1e6, cashOut: Number(d.cashOut) / 1e6 }
      } else if (name === 'exitusdcclosed' && exitUsdc) {
        const usdcOut = exitUsdc.cashOut + (Number(d.usdcFromSale) - Number(d.conversionFee)) / 1e6
        out.push({ kind: 'exit', sig, time, user: exitUsdc.user, shares: exitUsdc.shares, usdcOut, toUsdc: true })
        exitUsdc = null
      } else if (name === 'rebalanceopened') {
        opened = { keeper: d.keeper.toBase58(), legOut: d.legOut, legIn: d.legIn, amountOut: Number(d.amountOut) }
      } else if (name === 'rebalanceclosed' && opened) {
        out.push({ kind: 'rebalance', sig, time, ...opened, received: Number(d.received) })
        opened = null
      }
    }
    if (!any && sig === sigs[sigs.length - 1].signature) out.push({ kind: 'created', sig, time })
  })
  out.sort((a, b) => (b.time ?? 0) - (a.time ?? 0))
  return out
}

// ---------------------------------------------------------------------------
// Wallet position: cost basis from the wallet's own deposits / exits (average cost)
// ---------------------------------------------------------------------------

export interface WalletPosition {
  shares: number // index tokens held now (display units)
  costUsd: number // average-cost basis of the shares still held (includes entry fees paid)
  depositedUsd: number
  withdrawnUsd: number // USDC received from exits (asset exits count 0 here)
  realizedUsd: number // from USDC exits only
  events: number
}

/**
 * Reads the transaction history of the wallet's index-token account and folds deposits and exits
 * into an average-cost position. In-kind exits reduce shares and cost but realize nothing (the
 * holder keeps the assets); realized P&L only reflects exits to USDC.
 */
export async function fetchWalletPosition(connection: Connection, pot: PotView, wallet: PublicKey, limit = 200): Promise<WalletPosition> {
  const empty: WalletPosition = { shares: 0, costUsd: 0, depositedUsd: 0, withdrawnUsd: 0, realizedUsd: 0, events: 0 }
  const account = ata(wallet, pot.indexMint)
  let sigs: Awaited<ReturnType<Connection['getSignaturesForAddress']>> = []
  try {
    sigs = await connection.getSignaturesForAddress(account, { limit }, 'confirmed')
  } catch {
    return empty
  }
  if (sigs.length === 0) return empty
  const txs: Awaited<ReturnType<Connection['getParsedTransactions']>> = []
  for (let i = 0; i < sigs.length; i += 10) {
    const chunk = await connection.getParsedTransactions(
      sigs.slice(i, i + 10).map((s) => s.signature),
      { maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
    )
    txs.push(...chunk)
  }
  const program = readonlyProgram(connection)
  const parser = new EventParser(program.programId, program.coder)
  const me = wallet.toBase58()
  type Ev = { t: number; kind: 'deposit' | 'exit' | 'exitUsdc'; shares: number; usdc: number }
  const evs: Ev[] = []
  txs.forEach((tx) => {
    if (!tx || tx.meta?.err || !tx.meta?.logMessages) return
    const t = tx.blockTime ?? 0 // from the tx itself: batched RPC results are not always in request order
    let exitUsdc: { shares: number; cashOut: number } | null = null
    for (const ev of parser.parseLogs(tx.meta.logMessages)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d = ev.data as any
      const name = ev.name.toLowerCase()
      if (name === 'deposited' && d.user.toBase58() === me) {
        evs.push({ t, kind: 'deposit', shares: Number(d.shares) / 1e6, usdc: Number(d.amountUsdc) / 1e6 })
      } else if (name === 'exited' && d.user.toBase58() === me) {
        evs.push({ t, kind: 'exit', shares: Number(d.shares) / 1e6, usdc: Number(d.usdcOut) / 1e6 })
      } else if (name === 'exitusdcopened' && d.user.toBase58() === me) {
        exitUsdc = { shares: Number(d.shares) / 1e6, cashOut: Number(d.cashOut) / 1e6 }
      } else if (name === 'exitusdcclosed' && exitUsdc) {
        evs.push({ t, kind: 'exitUsdc', shares: exitUsdc.shares, usdc: exitUsdc.cashOut + (Number(d.usdcFromSale) - Number(d.conversionFee)) / 1e6 })
        exitUsdc = null
      }
    }
  })
  evs.sort((a, b) => a.t - b.t)
  const pos = { ...empty, events: evs.length }
  for (const e of evs) {
    if (e.kind === 'deposit') {
      pos.shares += e.shares
      pos.costUsd += e.usdc
      pos.depositedUsd += e.usdc
    } else {
      const frac = pos.shares > 0 ? Math.min(1, e.shares / pos.shares) : 0
      const costOut = pos.costUsd * frac
      pos.shares = Math.max(0, pos.shares - e.shares)
      pos.costUsd = Math.max(0, pos.costUsd - costOut)
      if (e.kind === 'exitUsdc') {
        pos.withdrawnUsd += e.usdc
        pos.realizedUsd += e.usdc - costOut
      }
      // In-kind exits: the assets are still the holder's, so nothing is realized here (the small
      // USDC cash share they receive is ignored for P&L).
    }
  }
  return pos
}
