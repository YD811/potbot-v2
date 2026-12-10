import { NextRequest, NextResponse } from 'next/server'
import { fetchAllPots, fetchPotActivity, fetchPotsBalances } from '@/lib/pot-index/client'
import { assetByMint, CURATED_POT_MINTS } from '@/lib/pot-index/registry'
import { operatorConnection } from '@/lib/pot-index/operator.server'

/**
 * GET /api/pot-index/inspect[?mint=<index mint>] — read-only proof of how a POTfolio holds money.
 * For each Pot: what sits in its own vaults (cash + each asset), the index-token supply, who holds
 * the index token, and for the latest deposits which tokens the depositor's wallet actually received.
 * Nothing is signed or sent.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function GET(req: NextRequest) {
  try {
    const connection = operatorConnection()
    const only = req.nextUrl.searchParams.get('mint')
    const all = await fetchAllPots(connection)
    const pots = all.filter((p) => (only ? p.indexMint.toBase58() === only : CURATED_POT_MINTS.has(p.indexMint.toBase58())))
    const bal = await fetchPotsBalances(connection, pots)
    const out = []
    for (const p of pots) {
      const b = bal[p.address.toBase58()]
      const vaults = p.legs.map((l, i) => ({
        symbol: assetByMint(l.mint.toBase58())?.symbol ?? l.mint.toBase58().slice(0, 4),
        amount: b.legs[i] / 10 ** l.decimals,
        owner: 'pot vault (PDA)',
      }))
      const largest = await connection.getTokenLargestAccounts(p.indexMint, 'confirmed').catch(() => null)
      const holders = []
      for (const a of (largest?.value ?? []).slice(0, 5)) {
        const info = await connection.getParsedAccountInfo(a.address).catch(() => null)
        const owner = (info?.value?.data as { parsed?: { info?: { owner?: string } } } | undefined)?.parsed?.info?.owner
        holders.push({ owner, amount: a.uiAmount })
      }
      // Latest deposits: token balances the depositor's wallet gained in that same transaction.
      const events = await fetchPotActivity(connection, p, 25).catch(() => [])
      const deposits = []
      for (const e of events.filter((x) => x.kind === 'deposit').slice(0, 3)) {
        const tx = await connection.getTransaction(e.sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null)
        const user = (e as { user: string }).user
        const pre = new Map((tx?.meta?.preTokenBalances ?? []).filter((t) => t.owner === user).map((t) => [t.mint, Number(t.uiTokenAmount.uiAmount ?? 0)]))
        const received = (tx?.meta?.postTokenBalances ?? [])
          .filter((t) => t.owner === user)
          .map((t) => ({ mint: t.mint, delta: Number(t.uiTokenAmount.uiAmount ?? 0) - (pre.get(t.mint) ?? 0) }))
          .filter((t) => Math.abs(t.delta) > 0)
          .map((t) => ({
            token: t.mint === p.indexMint.toBase58() ? `$${p.symbol} (index token)` : assetByMint(t.mint)?.symbol ?? (t.mint.startsWith('Pot') ? 'index' : t.mint.slice(0, 6)),
            delta: t.delta,
          }))
        deposits.push({ sig: e.sig, user, amountUsdc: (e as { amountUsdc: number }).amountUsdc, walletTokenChanges: received })
      }
      out.push({
        name: p.name,
        symbol: p.symbol,
        indexMint: p.indexMint.toBase58(),
        pot: p.address.toBase58(),
        indexSupply: b.supply / 1e6,
        cashUsdc: b.cash / 1e6,
        vaults,
        topIndexHolders: holders,
        latestDeposits: deposits,
      })
    }
    return NextResponse.json({ ok: true, pots: out, at: new Date().toISOString() })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

