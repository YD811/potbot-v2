import { EventParser } from '@coral-xyz/anchor'
import type { Connection, PublicKey } from '@solana/web3.js'
import { ata, readonlyProgram, type PotView } from '@/lib/pot-index/client'
import type { LedgerEvent } from './compute'

/**
 * This wallet's deposits and exits for one POTFolio, from the program events in the history of
 * its index-token account. Amounts come from the events, so they match the chain exactly.
 */
export async function fetchWalletLedger(connection: Connection, pot: PotView, wallet: PublicKey, limit = 300): Promise<LedgerEvent[]> {
  const account = ata(wallet, pot.indexMint)
  let sigs: Awaited<ReturnType<Connection['getSignaturesForAddress']>> = []
  try {
    sigs = await connection.getSignaturesForAddress(account, { limit }, 'confirmed')
  } catch {
    return []
  }
  if (sigs.length === 0) return []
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
  const potKey = pot.address.toBase58()
  const out: LedgerEvent[] = []
  for (const tx of txs) {
    if (!tx || tx.meta?.err || !tx.meta?.logMessages) continue
    const t = tx.blockTime ?? 0
    const sig = tx.transaction.signatures[0]
    let opened: { shares: number; cashOut: number } | null = null
    for (const ev of parser.parseLogs(tx.meta.logMessages)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d = ev.data as any
      if (d.pot && d.pot.toBase58() !== potKey) continue
      const name = ev.name.toLowerCase()
      const mine = d.user && d.user.toBase58() === me
      if (name === 'deposited' && mine) {
        out.push({ t, sig, kind: 'deposit', usdc: Number(d.amountUsdc) / 1e6, feeUsdc: Number(d.feeUsdc) / 1e6, shares: Number(d.shares) / 1e6 })
      } else if (name === 'exited' && mine) {
        out.push({ t, sig, kind: 'exit', usdc: Number(d.usdcOut) / 1e6, feeUsdc: 0, shares: Number(d.shares) / 1e6 })
      } else if (name === 'exitusdcopened' && mine) {
        opened = { shares: Number(d.shares) / 1e6, cashOut: Number(d.cashOut) / 1e6 }
      } else if (name === 'exitusdcclosed' && opened) {
        const fee = Number(d.conversionFee) / 1e6
        out.push({ t, sig, kind: 'exitUsdc', usdc: opened.cashOut + Number(d.usdcFromSale) / 1e6 - fee, feeUsdc: fee, shares: opened.shares })
        opened = null
      }
    }
  }
  return out.sort((a, b) => a.t - b.t)
}
