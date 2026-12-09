import { NextResponse } from 'next/server'
import { PACKET_DATA_SIZE, PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from '@solana/web3.js'
import { createAssociatedTokenAccountIdempotentInstruction, createBurnCheckedInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import registry from '@/lib/pot-index/assets.devnet.json'
import { blockedLegClaims, buildClaimLeg, buildDeposit, buildExit, buildExitAssetPair, buildExitUsdcPair, fetchPot, fetchPotBalances, legAta, EXIT_FEE_BPS } from '@/lib/pot-index/client'
import {
  assertDevnet,
  buildHolderTx,
  fetchLegPrices,
  HOLDER_PRICES,
  oraclePriceIxs,
  issueToken,
  missingAtaCreations,
  mmPayInstruction,
  newTicket,
  operatorConnection,
  operatorKeypair,
  potProgram,
  priceAccountFor,
  quoteExitUsdc,
  refreshPrices,
  txSize,
} from '@/lib/pot-index/operator.server'

/**
 * POST /api/pot-index/tx/prepare
 *   { kind: 'deposit', wallet, mint, amountUsdc, referrer? }
 *   { kind: 'exit', wallet, mint, shares }          in kind
 *   { kind: 'exit-usdc', wallet, mint, shares }     sold to the devnet market maker
 *   { kind: 'claim', wallet, mint, legMint }       pay out a claim on a leg the issuer had paused/frozen
 *   { kind: 'exit-sol', wallet, mint, shares, mode } paid out in SOL (devnet: the test SOL asset):
 *       mode 'program' (default): exit_asset_open → sell → exit_asset_close, the program guarantees
 *                                 the minimum in SOL;
 *       mode 'swap':              exit_usdc_open → sell → exit_usdc_close → USDC→SOL swap, the
 *                                 program guarantees the minimum in USDC, the last hop is guarded
 *                                 by the swap's own minimum (Jupiter on mainnet).
 * Returns ONE transaction for the holder to sign (recent blockhash: about a minute to sign) and a token
 * for /tx/submit. See operator.server.ts for the why.
 */
export const runtime = 'nodejs'
export const maxDuration = 60

type Body = { kind?: string; wallet?: string; mint?: string; amountUsdc?: number; shares?: string | number; referrer?: string | null; mode?: string; legMint?: string }

export async function POST(req: Request) {
  try {
    assertDevnet()
    const op = operatorKeypair()
    const b = (await req.json()) as Body
    const kind = String(b.kind)
    const wallet = new PublicKey(b.wallet ?? '')
    const mint = new PublicKey(b.mint ?? '')
    const connection = operatorConnection()
    const usdcMint = new PublicKey(registry.usdcMint)
    const treasury = new PublicKey(registry.treasury)
    const pot = await fetchPot(connection, mint)
    if (!pot) return NextResponse.json({ error: 'pot not found' }, { status: 404 })
    const program = potProgram(connection, wallet)
    let feedIds = pot.legs.map((l) => l.feedId)

    let ixs: TransactionInstruction[]
    let summary: Record<string, string> = {}
    let needsPrices = true
    if (kind === 'deposit') {
      const amountUsdc = Number(b.amountUsdc)
      if (!(amountUsdc >= 1)) return NextResponse.json({ error: 'amount' }, { status: 400 })
      const referrer = b.referrer ? new PublicKey(b.referrer) : null
      // Fresh prices now so the wallet's own simulation passes; refreshed again right before submit.
      const priceUpdates = await refreshPrices(connection, op, feedIds)
      ixs = await buildDeposit(program, { pot, user: wallet, usdcMint, treasury, amountUsdc, minSharesOut: 0, referrer: referrer && !referrer.equals(wallet) ? referrer : null, priceUpdates })
    } else if (kind === 'exit') {
      const shares = Number(b.shares)
      if (!(shares > 0)) return NextResponse.json({ error: 'shares' }, { status: 400 })
      // A leg the issuer has paused or frozen becomes a claim (paid later by claim_leg).
      const claims = await blockedLegClaims(connection, pot, wallet)
      ixs = await buildExit(program, { pot, user: wallet, usdcMint, shares, claims })
      needsPrices = false
    } else if (kind === 'exit-usdc') {
      const shares = BigInt(b.shares ?? 0)
      if (shares <= 0n) return NextResponse.json({ error: 'shares' }, { status: 400 })
      const bal = await fetchPotBalances(connection, pot)
      if (BigInt(bal.supply) < shares) return NextResponse.json({ error: 'shares exceed supply' }, { status: 400 })
      const { legOut, payUsdc } = await quoteExitUsdc(pot, bal, shares, EXIT_FEE_BPS)
      const priceUpdates = await refreshPrices(connection, op, feedIds)
      const { pre, open, close } = await buildExitUsdcPair(program, { pot, user: wallet, usdcMint, treasury, shares: Number(shares), minUsdcOut: 0, priceUpdates })
      // Devnet "sale": the legs are test tokens the market maker mints, so selling them to it is
      // burning them (saves the market maker's three receiving accounts so the transaction fits in
      // one packet). Mainnet: Jupiter swaps here.
      const sale: TransactionInstruction[] = []
      pot.legs.forEach((l, i) => {
        if (legOut[i] === 0n) return
        sale.push(createBurnCheckedInstruction(legAta(wallet, l), l.mint, wallet, legOut[i], l.decimals, [], l.tokenProgram))
      })
      ixs = [...pre, open, ...sale, ...mmPayInstruction(op, wallet, usdcMint, payUsdc), close]
      summary = { payUsdc: payUsdc.toString() }
    } else if (kind === 'claim') {
      ixs = await buildClaimLeg(program, pot, wallet, new PublicKey(b.legMint ?? ''))
      needsPrices = false
    } else if (kind === 'exit-sol') {
      const shares = BigInt(b.shares ?? 0)
      if (shares <= 0n) return NextResponse.json({ error: 'shares' }, { status: 400 })
      const mode = b.mode === 'swap' ? 'swap' : 'program'
      const bal = await fetchPotBalances(connection, pot)
      if (BigInt(bal.supply) < shares) return NextResponse.json({ error: 'shares exceed supply' }, { status: 400 })
      const sol = registry.assets.SOL
      const solMint = new PublicKey(sol.mint)
      const { legOut, payUsdc } = await quoteExitUsdc(pot, bal, shares, EXIT_FEE_BPS)
      const solPrice = (await fetchLegPrices([sol.feedId]))[sol.feedId]?.price ?? 0
      if (!(solPrice > 0)) return NextResponse.json({ error: 'no SOL price' }, { status: 503 })
      const usdToLamports = (microUsd: bigint) => BigInt(Math.floor((Number(microUsd) / 1e6 / solPrice) * 10 ** sol.decimals))
      const total = BigInt(bal.supply)
      const cashOut =
        shares === total ? BigInt(bal.cash) : ((BigInt(bal.cash) * shares) / total * BigInt(10_000 - EXIT_FEE_BPS)) / 10_000n
      const priceUpdates = await refreshPrices(connection, op, [...feedIds, sol.feedId])
      feedIds = [...feedIds, sol.feedId]
      // Devnet "sale": the legs, the cash and test USDC are test tokens the market maker mints, so
      // selling them to it is burning them; it pays by minting test SOL. Mainnet: Jupiter swaps.
      const burn = (m: PublicKey, amount: bigint, decimals: number) =>
        amount > 0n ? [createBurnCheckedInstruction(getAssociatedTokenAddressSync(m, wallet), m, wallet, amount, decimals)] : []
      if (mode === 'program') {
        const { pre, open, close } = await buildExitAssetPair(program, {
          pot, user: wallet, usdcMint, treasury, payoutMint: solMint, payoutPriceUpdate: priceAccountFor(op, sol.feedId),
          shares: Number(shares), minOut: 0, priceUpdates: priceUpdates.slice(0, pot.legs.length),
        })
        // The SOL leg (if any) is paid in kind and kept; everything else is sold for SOL at mid.
        let sellUsd = cashOut
        const sale: TransactionInstruction[] = [...burn(usdcMint, cashOut, 6)]
        const prices = await fetchLegPrices(pot.legs.map((l) => l.feedId))
        pot.legs.forEach((l, i) => {
          if (legOut[i] === 0n || l.mint.equals(solMint)) return
          sale.push(createBurnCheckedInstruction(legAta(wallet, l), l.mint, wallet, legOut[i], l.decimals, [], l.tokenProgram))
          sellUsd += BigInt(Math.floor((Number(legOut[i]) / 10 ** l.decimals) * (prices[l.feedId]?.price ?? 0) * 1e6))
        })
        const paySol = usdToLamports(sellUsd)
        ixs = [...pre, open, ...sale, ...mmPayInstruction(op, wallet, solMint, paySol), close]
        summary = { paySol: paySol.toString(), mode }
      } else {
        const { pre, open, close } = await buildExitUsdcPair(program, {
          pot, user: wallet, usdcMint, treasury, shares: Number(shares), minUsdcOut: 0, priceUpdates: priceUpdates.slice(0, pot.legs.length),
        })
        const sale: TransactionInstruction[] = []
        pot.legs.forEach((l, i) => {
          if (legOut[i] > 0n) sale.push(createBurnCheckedInstruction(legAta(wallet, l), l.mint, wallet, legOut[i], l.decimals, [], l.tokenProgram))
        })
        // After close the holder has cash + sale − conversion fee (≤ 0.10% of the sale): swap that
        // much USDC to SOL, leaving at most a few micro-USDC of dust.
        const hop = cashOut + payUsdc - (payUsdc + 999n) / 1000n - 1n
        const paySol = hop > 0n ? usdToLamports(hop) : 0n
        const solAta = getAssociatedTokenAddressSync(solMint, wallet)
        ixs = [
          ...pre,
          createAssociatedTokenAccountIdempotentInstruction(wallet, solAta, wallet, solMint),
          open, ...sale, ...mmPayInstruction(op, wallet, usdcMint, payUsdc), close,
          ...(hop > 0n ? burn(usdcMint, hop, 6) : []),
          ...mmPayInstruction(op, wallet, solMint, paySol),
        ]
        summary = { paySol: paySol.toString(), mode }
      }
    } else return NextResponse.json({ error: 'kind' }, { status: 400 })

    // The holder pays the rent of its new token accounts (security.md, O1). The creations ride in
    // the holder's transaction when it fits in one packet; otherwise they go first, in a setup
    // transaction the holder signs in the same wallet prompt.
    const { creations, rest } = await missingAtaCreations(connection, wallet, ixs)
    // POT_INDEX_HOLDER_PRICES=bundle (CoinGecko mode): the price writes ride at the start of the
    // holder's own transaction, co-signed by the oracle authority at submit. The holder then has
    // max_price_age_secs to sign instead of the blockhash lifetime, so the default is to write the
    // prices in the operator's transaction right before submit (operator.server.ts).
    const bundle = needsPrices && HOLDER_PRICES === 'bundle' ? (await oraclePriceIxs(connection, feedIds)).ixs : []
    const built = await buildHolderTx(connection, op, wallet, [...creations, ...bundle, ...rest])
    const { blockhash, lastValidBlockHeight } = built
    const v0 = (list: TransactionInstruction[]) =>
      new VersionedTransaction(new TransactionMessage({ payerKey: wallet, recentBlockhash: blockhash, instructions: list }).compileToV0Message())
    let tx = built.tx
    let setup: VersionedTransaction | null = null
    let bundled = bundle.length > 0
    if (creations.length && txSize(tx) > PACKET_DATA_SIZE) {
      setup = v0(creations)
      tx = v0([...bundle, ...rest])
    }
    // The price writes do not fit next to this action: leave them to the operator's own transaction.
    if (bundled && txSize(tx) > PACKET_DATA_SIZE) {
      bundled = false
      tx = v0(setup ? rest : [...creations, ...rest])
      if (!setup && creations.length && txSize(tx) > PACKET_DATA_SIZE) {
        setup = v0(creations)
        tx = v0(rest)
      }
    }
    const token = issueToken(op, newTicket(kind, wallet, mint, needsPrices && !bundled ? feedIds : [], tx, { blockhash, lastValidBlockHeight }, setup))
    const b64 = (v: VersionedTransaction) => Buffer.from(v.serialize()).toString('base64')
    return NextResponse.json({ ok: true, tx: b64(tx), ...(setup ? { setup: b64(setup) } : {}), token, ...summary })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

