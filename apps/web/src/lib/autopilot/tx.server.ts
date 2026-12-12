/**
 * The Autopilot run transaction. One atomic transaction per run:
 *
 *   1. transferChecked  person's USDC → strategy agent   (agent signs as SPL delegate, capped by the
 *                                                         allowance the person approved)
 *   2. deposit          strategy agent → pot             (pot_index; the depositor must own the USDC)
 *   3. transferChecked  index tokens agent → person      (at least the minimum the program guarantees)
 *   4. memo             potbot-autopilot|<strategy>|<slot>|<rule hash>
 *
 * If any instruction fails, nothing moves. The master agent pays fees and rent; the strategy agent
 * signs. The few index-token units above the guaranteed minimum are swept to the person right
 * after (same owner, same strategy address, so the dust can only ever be theirs).
 *
 * Why not deposit straight from the person's wallet: pot_index `deposit` requires the signer to own
 * both the USDC account and the index-token account. Changing that would change the audited
 * program; this keeps the program as is.
 */
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type Keypair,
} from '@solana/web3.js'
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createApproveCheckedInstruction,
  createRevokeInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import registry from '@/lib/pot-index/assets.devnet.json'
import { ata, buildDeposit, INDEX_DECIMALS, type PotView } from '@/lib/pot-index/client'
import { potProgram, refreshPrices, sendAndConfirm } from '@/lib/pot-index/operator.server'

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const USDC_DECIMALS = 6
/** Shares slippage between simulation and execution. Anything above the minimum is swept. */
const SHARES_TOLERANCE_BPS = 100

export function memoIx(text: string): TransactionInstruction {
  return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(text, 'utf8') })
}

export function usdcMint(): PublicKey {
  return new PublicKey(registry.usdcMint)
}

/**
 * What the person signs once when they turn a strategy on: approve the strategy agent for the
 * total cap, plus a memo committing the rule hash on-chain. Revocable any time (`buildRevokeTx`).
 */
export function approveInstructions(owner: PublicKey, strategyAgent: PublicKey, totalCapUsdc: number, memo: string): TransactionInstruction[] {
  const mint = usdcMint()
  return [
    createApproveCheckedInstruction(ata(owner, mint), mint, strategyAgent, owner, BigInt(Math.round(totalCapUsdc * 1e6)), USDC_DECIMALS),
    memoIx(memo),
  ]
}

export function revokeInstructions(owner: PublicKey, memo: string): TransactionInstruction[] {
  return [createRevokeInstruction(ata(owner, usdcMint()), owner), memoIx(memo)]
}

/** Read the SPL delegate + delegated amount on the person's USDC account. */
export async function readAllowance(connection: Connection, owner: PublicKey): Promise<{ delegate: string | null; amountUsdc: number; balanceUsdc: number }> {
  const info = await connection.getAccountInfo(ata(owner, usdcMint()), 'confirmed')
  if (!info) return { delegate: null, amountUsdc: 0, balanceUsdc: 0 }
  const d = info.data
  // SPL Token account: mint 0..32, owner 32..64, amount 64..72, delegate COption 72..108, ..., delegated_amount 121..129
  const balance = Number(d.readBigUInt64LE(64))
  const hasDelegate = d.readUInt32LE(72) === 1
  const delegate = hasDelegate ? new PublicKey(d.subarray(76, 108)).toBase58() : null
  const delegated = hasDelegate ? Number(d.readBigUInt64LE(121)) : 0
  return { delegate, amountUsdc: delegated / 1e6, balanceUsdc: balance / 1e6 }
}

async function compile(connection: Connection, payer: Keypair, signers: Keypair[], ixs: TransactionInstruction[]) {
  const bh = await connection.getLatestBlockhash('confirmed')
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: bh.blockhash, instructions: ixs }).compileToV0Message())
  tx.sign([payer, ...signers])
  return { tx, bh }
}

export interface RunTxInput {
  connection: Connection
  /** Pays fees and rent; also the devnet price writer (operator). */
  master: Keypair
  /** Price writer for the devnet oracle. On devnet this is the web operator key. */
  operator: Keypair
  agent: Keypair
  pot: PotView
  owner: PublicKey
  amountUsdc: number
  memo: string
}

export interface RunTxResult {
  signature: string
  sharesMin: bigint
  sweepSignature: string | null
}

const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')

/**
 * Every token account the run touches, created (idempotent) in a separate prep transaction paid by
 * the master. Keeping them out of the atomic run keeps it under the 1232-byte limit for 4-leg pots.
 */
function prepInstructions(i: RunTxInput, depositIxs: TransactionInstruction[]): TransactionInstruction[] {
  const mint = usdcMint()
  const agent = i.agent.publicKey
  const payer = i.master.publicKey
  const fromDeposit = depositIxs
    .filter((ix) => ix.programId.equals(ATA_PROGRAM))
    .map((ix) => new TransactionInstruction({ ...ix, keys: ix.keys.map((k, j) => (j === 0 ? { ...k, pubkey: payer } : k)) }))
  return [
    createAssociatedTokenAccountIdempotentInstruction(payer, getAssociatedTokenAddressSync(mint, agent), agent, mint),
    createAssociatedTokenAccountIdempotentInstruction(payer, ata(i.owner, i.pot.indexMint), i.owner, i.pot.indexMint),
    ...fromDeposit,
  ]
}

/** The atomic run: pull USDC under the allowance, deposit as the agent, hand the shares over, memo. */
export function runInstructions(i: RunTxInput, depositIxs: TransactionInstruction[], sharesOut: bigint): TransactionInstruction[] {
  const mint = usdcMint()
  const agent = i.agent.publicKey
  const amount = BigInt(Math.round(i.amountUsdc * 1e6))
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
    createTransferCheckedInstruction(ata(i.owner, mint), mint, getAssociatedTokenAddressSync(mint, agent), agent, amount, USDC_DECIMALS),
    ...depositIxs.filter((ix) => !ix.programId.equals(ATA_PROGRAM)),
  ]
  if (sharesOut > 0n) {
    ixs.push(createTransferCheckedInstruction(ata(agent, i.pot.indexMint), i.pot.indexMint, ata(i.owner, i.pot.indexMint), agent, sharesOut, INDEX_DECIMALS, [], TOKEN_PROGRAM_ID))
  }
  ixs.push(memoIx(i.memo))
  return ixs
}

/** Simulate, then send the run with min shares = simulated − tolerance. Returns signatures. */
export async function executeRun(i: RunTxInput): Promise<RunTxResult> {
  const { connection, pot } = i
  const program = potProgram(connection, i.agent.publicKey)
  const priceUpdates = await refreshPrices(connection, i.operator, pot.legs.map((l) => l.feedId))
  const depositArgs = { pot, user: i.agent.publicKey, usdcMint: usdcMint(), treasury: new PublicKey(registry.treasury), amountUsdc: i.amountUsdc, priceUpdates }

  // 0. Token accounts first (idempotent, no funds move).
  const prepDeposit = await buildDeposit(program, { ...depositArgs, minSharesOut: 0 })
  const prep = await compile(connection, i.master, [], prepInstructions(i, prepDeposit))
  await sendAndConfirm(connection, prep.tx, prep.bh)

  // 1. Simulate without the share transfer to learn the exact shares the program mints now.
  const sim = await compile(connection, i.master, [i.agent], runInstructions(i, prepDeposit, 0n))
  const agentIndex = ata(i.agent.publicKey, pot.indexMint)
  const before = await connection.getTokenAccountBalance(agentIndex, 'confirmed').then((b) => BigInt(b.value.amount)).catch(() => 0n)
  const res = await connection.simulateTransaction(sim.tx, { sigVerify: false, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [agentIndex.toBase58()] } })
  if (res.value.err) throw new Error(`simulation failed: ${JSON.stringify(res.value.err)} ${(res.value.logs ?? []).slice(-4).join(' | ')}`)
  const acc = res.value.accounts?.[0]
  if (!acc) throw new Error('simulation returned no index account')
  const after = Buffer.from(acc.data[0], 'base64').readBigUInt64LE(64)
  const minted = after - before
  if (minted <= 0n) throw new Error('simulation minted no shares')
  const sharesMin = (minted * BigInt(10_000 - SHARES_TOLERANCE_BPS)) / 10_000n

  // 2. Real run: the program refuses to mint fewer than sharesMin, and the person gets them in the same transaction.
  const real = await compile(connection, i.master, [i.agent], runInstructions(i, await buildDeposit(program, { ...depositArgs, minSharesOut: Number(sharesMin) }), sharesMin))
  const signature = await sendAndConfirm(connection, real.tx, real.bh)

  // 3. Sweep whatever is left on the strategy address (the units above the minimum).
  const sweepSignature = await sweep(connection, i.master, i.agent, pot, i.owner).catch(() => null)
  return { signature, sharesMin, sweepSignature }
}

/** Send every index token on the strategy address to its owner. Safe to call any time. */
export async function sweep(connection: Connection, master: Keypair, agent: Keypair, pot: PotView, owner: PublicKey): Promise<string | null> {
  const agentIndex = ata(agent.publicKey, pot.indexMint)
  const bal = await connection.getTokenAccountBalance(agentIndex, 'confirmed').then((b) => BigInt(b.value.amount)).catch(() => 0n)
  if (bal <= 0n) return null
  const { tx, bh } = await compile(connection, master, [agent], [
    createAssociatedTokenAccountIdempotentInstruction(master.publicKey, ata(owner, pot.indexMint), owner, pot.indexMint),
    createTransferCheckedInstruction(agentIndex, pot.indexMint, ata(owner, pot.indexMint), agent.publicKey, bal, INDEX_DECIMALS),
  ])
  return sendAndConfirm(connection, tx, bh)
}
