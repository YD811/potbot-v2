import { EventParser } from '@coral-xyz/anchor'
import type { Connection, PublicKey } from '@solana/web3.js'
import { ata, readonlyProgram, type PotView } from '@/lib/pot-index/client'
import type { Harvest, Watering } from './model'

export interface PlantHistory {
  waterings: Watering[]
  harvests: Harvest[]
  /** index tokens still held (display units) */
  shares: number
  /** average-cost basis of the shares still held, USD */
  costUsd: number
}

type Ev = { t: number; sig: string; kind: 'deposit' | 'exit'; shares: number; usdc: number }

/** Fold deposits and exits (oldest first) into waterings, harvests and an average-cost position. */
export function foldHistory(evs: Ev[]): PlantHistory {
  const sorted = [...evs].sort((a, b) => a.t - b.t)
  const out: PlantHistory = { waterings: [], harvests: [], shares: 0, costUsd: 0 }
  for (const e of sorted) {
    if (e.kind === 'deposit') {
      out.waterings.push({ t: e.t, usdc: e.usdc, sig: e.sig })
      out.shares += e.shares
      out.costUsd += e.usdc
    } else {
      const frac = out.shares > 0 ? Math.min(1, e.shares / out.shares) : 0
      out.costUsd = Math.max(0, out.costUsd * (1 - frac))
      out.shares = Math.max(0, out.shares - e.shares)
      out.harvests.push({ t: e.t, shares: e.shares, usdc: e.usdc, sig: e.sig })
    }
  }
  return out
}

/**
 * The plant's whole life, read from the program's own events on the holder's index-token
 * account. Nothing is stored off-chain, so the garden cannot be faked.
 */
export async function fetchPlantHistory(connection: Connection, pot: PotView, wallet: PublicKey, limit = 300): Promise<PlantHistory> {
  const empty: PlantHistory = { waterings: [], harvests: [], shares: 0, costUsd: 0 }
  let sigs: Awaited<ReturnType<Connection['getSignaturesForAddress']>> = []
  try {
    sigs = await connection.getSignaturesForAddress(ata(wallet, pot.indexMint), { limit }, 'confirmed')
  } catch {
    return empty
  }
  if (!sigs.length) return empty
  const program = readonlyProgram(connection)
  const parser = new EventParser(program.programId, program.coder)
  const me = wallet.toBase58()
  const evs: Ev[] = []
  for (let i = 0; i < sigs.length; i += 10) {
    const chunk = await connection.getParsedTransactions(
      sigs.slice(i, i + 10).map((s) => s.signature),
      { maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
    )
    for (const tx of chunk) {
      if (!tx || tx.meta?.err || !tx.meta?.logMessages) continue
      const t = tx.blockTime ?? 0
      const sig = tx.transaction.signatures[0]
      let opened: { shares: number; cash: number } | null = null
      for (const ev of parser.parseLogs(tx.meta.logMessages)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const d = ev.data as any
        const name = ev.name.toLowerCase()
        const mine = d?.user?.toBase58?.() === me
        if (name === 'deposited' && mine) evs.push({ t, sig, kind: 'deposit', shares: Number(d.shares) / 1e6, usdc: Number(d.amountUsdc) / 1e6 })
        else if (name === 'exited' && mine) evs.push({ t, sig, kind: 'exit', shares: Number(d.shares) / 1e6, usdc: Number(d.usdcOut) / 1e6 })
        else if ((name === 'exitusdcopened' || name === 'exitassetopened') && mine) opened = { shares: Number(d.shares) / 1e6, cash: Number(d.cashOut ?? 0) / 1e6 }
        else if ((name === 'exitusdcclosed' || name === 'exitassetclosed') && opened) {
          const sale = Number(d.usdcFromSale ?? 0) - Number(d.conversionFee ?? 0)
          evs.push({ t, sig, kind: 'exit', shares: opened.shares, usdc: opened.cash + sale / 1e6 })
          opened = null
        }
      }
      if (opened) evs.push({ t, sig, kind: 'exit', shares: opened.shares, usdc: opened.cash })
    }
  }
  return foldHistory(evs)
}
