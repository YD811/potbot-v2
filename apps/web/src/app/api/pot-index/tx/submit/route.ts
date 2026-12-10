import { NextResponse } from 'next/server'
import { PublicKey, VersionedTransaction } from '@solana/web3.js'
import { fetchPot } from '@/lib/pot-index/client'
import { allocateAsKeeper, assertDevnet, operatorConnection, operatorKeypair, priceAccountsFor, refreshPrices, sendAndConfirm, verifyToken } from '@/lib/pot-index/operator.server'
import { oracleAuthorityKeypair, PRICE_ORACLE } from '@/lib/pot-index/coingecko-oracle.server'

/**
 * POST /api/pot-index/tx/submit  { tx: base64 (signed by the holder), token }
 * The operator refreshes the prices the transaction reads (CoinGecko PriceFeed accounts by
 * default, Pyth with PRICE_ORACLE=pyth), adds its own signature when the transaction needs it
 * (devnet market maker; the oracle authority when the price writes ride in the transaction),
 * sends, confirms. For a deposit it then deploys the cash into
 * the basket as keeper. The token proves the operator built exactly these message bytes, so it
 * never co-signs anything else.
 */
export const runtime = 'nodejs'
export const maxDuration = 120

export async function POST(req: Request) {
  try {
    assertDevnet()
    const op = operatorKeypair()
    const b = (await req.json()) as { tx?: string; setup?: string; token?: string; timing?: unknown }
    if (b.timing) console.log('[potfolio submit] timing', JSON.stringify(b.timing))
    const tx = VersionedTransaction.deserialize(Buffer.from(b.tx ?? '', 'base64'))
    // The holder's own setup transaction (its new token accounts, holder pays), when there is one.
    const setup = b.setup ? VersionedTransaction.deserialize(Buffer.from(b.setup, 'base64')) : null
    const t = verifyToken(op, tx, b.token ?? '', setup)
    const keysDbg = tx.message.staticAccountKeys.map((k) => k.toBase58().slice(0, 6))
    console.log('[potfolio submit] tx', JSON.stringify({ kind: t.kind, sameBlockhash: tx.message.recentBlockhash === t.blockhash, nIx: tx.message.compiledInstructions.length, programs: tx.message.compiledInstructions.map((ci) => tx.message.staticAccountKeys[ci.programIdIndex].toBase58().slice(0, 8)), sigs: tx.signatures.length, keys: keysDbg.length, alt: tx.message.addressTableLookups.length }))
    const keys = tx.message.staticAccountKeys
    const holder = new PublicKey(t.wallet)
    const hi = keys.findIndex((k) => k.equals(holder))
    if (hi < 0 || tx.signatures[hi].every((x) => x === 0)) return NextResponse.json({ error: 'not signed by the holder' }, { status: 400 })
    const connection = operatorConnection()
    if (setup) await sendAndConfirm(connection, setup, { blockhash: t.blockhash, lastValidBlockHeight: t.lastValidBlockHeight })
    if (t.feedIds.length) await refreshPrices(connection, op, t.feedIds)
    const opIndex = keys.findIndex((k) => k.equals(op.publicKey))
    if (opIndex >= 0 && tx.message.isAccountSigner(opIndex)) tx.sign([op])
    // Price writes bundled in the holder's transaction need the oracle authority's signature. The
    // token already proved the operator built every instruction in it.
    if (PRICE_ORACLE === 'coingecko') {
      const oracle = oracleAuthorityKeypair()
      const oi = keys.findIndex((k) => k.equals(oracle.publicKey))
      if (oi >= 0 && oi !== opIndex && tx.message.isAccountSigner(oi)) tx.sign([oracle])
    }
    const sig = await sendAndConfirm(connection, tx, { blockhash: t.blockhash, lastValidBlockHeight: t.lastValidBlockHeight })
    let allocated: string[] = []
    if (t.kind === 'deposit') {
      try {
        const pot = await fetchPot(connection, new PublicKey(t.mint))
        if (pot) {
          const legFeeds = pot.legs.map((l) => l.feedId)
          // CoinGecko mode: each keeper trade writes its prices in its own transaction.
          const accounts = PRICE_ORACLE === 'coingecko' ? priceAccountsFor(op, legFeeds) : await refreshPrices(connection, op, legFeeds)
          const errs: string[] = []
          allocated = await allocateAsKeeper(connection, op, pot, accounts, errs)
          if (errs.length) console.warn('[potfolio submit] allocate after deposit:', errs.join(' | '))
        }
      } catch (e) {
        // The keeper cron (/api/cron/potfolio-keeper) finishes the rest.
        console.warn('[potfolio submit] allocate after deposit failed:', e instanceof Error ? e.message.slice(0, 400) : String(e))
      }
    }
    return NextResponse.json({ ok: true, sig, allocated })
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    console.error('[potfolio submit] failed', m.slice(0, 600))
    const low = m.toLowerCase()
    // StalePrice: the prices bundled in the transaction aged past max_price_age_secs while it was being signed.
    if (low.includes('blockhash not found') || low.includes('block height exceeded') || low.includes('expired') || low.includes('staleprice'))
      return NextResponse.json({ error: 'That signature took longer than the network allows (about a minute). Nothing changed. Confirm again.', expired: true }, { status: 409 })
    return NextResponse.json({ error: m }, { status: 500 })
  }
}
