'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useWallet } from '@solana/wallet-adapter-react'
import { VersionedTransaction, Transaction, TransactionInstruction, PublicKey } from '@solana/web3.js'
import { createRevokeInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { usePotIndexProgram, usePots } from '@/hooks/usePotIndex'
import { POT_INDEX_SETTINGS, explorerTx, explorerAddress, isCuratedPot } from '@/lib/pot-index/registry'
import { ConnectButton } from '@/components/ConnectButton'
import type { StrategyRule } from '@/lib/autopilot/strategy'

const DISCLAIMER =
  'Autopilot runs the rule you write and explains data. It is not financial advice: it does not recommend assets, amounts or timing, and does not promise returns. Crypto and tokenized assets can lose value. Devnet test tokens only.'

const EXAMPLES = [
  '25 USDC every Monday, no more than 100 USDC per month, stop after 300 USDC total',
  '10 USDC every day at 9 UTC, skip if the pot is up more than 15% in 7 days',
  '$50 on the 1st of every month, skip if the pot is down more than 30% in 30 days',
]

const COPILOT_CHIPS = ['Why did this pot move this week?', 'What did my Autopilot do last time?', 'How does exit work?', 'What are the risks in this pot?']

interface ParseResp {
  rule: StrategyRule | null
  errors: string[]
  assumptions: string[]
  description: string | null
  parser: 'llm' | 'rules'
}
interface Check {
  name: string
  pass: boolean
  detail: string
}
interface Run {
  id: string
  slot: string
  status: string
  amount_usdc: number
  summary: string | null
  checks: Check[] | null
  signature: string | null
  error: string | null
  created_at: string
}
interface Strat {
  id: string
  pot_mint: string
  status: string
  agent: string
  description: string
  nextRun: string | null
  onChainActive: boolean
  approve_sig: string | null
  budget: { spentTotal: number; remainingTotal: number; remainingThisMonth: number | null }
  runs: Run[]
}
interface Answer {
  q: string
  answer: string
  source: string
  facts?: { label: string; value: number; unit: string; source: string; at: string }[]
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json()
  if (!r.ok) throw new Error(j.details?.join('; ') || j.error || `HTTP ${r.status}`)
  return j as T
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function AutopilotPage() {
  const pots = usePots()
  const { connection, wallet, pubkey } = usePotIndexProgram()
  const { signMessage } = useWallet()
  const owner = pubkey?.toBase58() ?? null

  // PotBot's own POTfolios only: test Pots made while building stay out of the picker.
  // ?pot=<index mint> (from the Dashboard's "Auto-water") preselects that POTfolio, even one the wallet built itself.
  const [wanted, setWanted] = useState<string | null>(null)
  useEffect(() => {
    setWanted(new URLSearchParams(window.location.search).get('pot'))
  }, [])
  const live = useMemo(() => (pots.data ?? []).filter((p) => p.finalized && !p.paused && (isCuratedPot(p) || p.indexMint.toBase58() === wanted)), [pots.data, wanted])
  const [potMint, setPotMint] = useState<string>('')
  useEffect(() => {
    if (potMint || !live.length) return
    const pick = [wanted, POT_INDEX_SETTINGS.flagship].find((m) => m && live.some((p) => p.indexMint.toBase58() === m))
    setPotMint(pick ?? live[0].indexMint.toBase58())
  }, [live, potMint, wanted])
  const pot = live.find((p) => p.indexMint.toBase58() === potMint)

  const [text, setText] = useState(EXAMPLES[0])
  const [parsed, setParsed] = useState<ParseResp | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [strats, setStrats] = useState<Strat[]>([])
  const [allowance, setAllowance] = useState<{ delegate: string | null; amountUsdc: number; balanceUsdc: number } | null>(null)

  const refresh = useCallback(async () => {
    if (!owner) return
    try {
      const r = await fetch(`/api/autopilot/strategies?owner=${owner}`, { cache: 'no-store' })
      const j = await r.json()
      if (r.ok) {
        setStrats(j.strategies)
        setAllowance(j.allowance)
      }
    } catch {
      /* keep last */
    }
  }, [owner])
  useEffect(() => {
    refresh()
    const t = setInterval(refresh, 30_000)
    return () => clearInterval(t)
  }, [refresh])

  const readRule = async () => {
    setErr(null)
    setParsed(null)
    setBusy('parse')
    try {
      setParsed(await post<ParseResp>('/api/autopilot/parse', { text, potMint }))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const turnOn = async () => {
    if (!wallet || !owner || !parsed?.rule) return
    setErr(null)
    setBusy('approve')
    try {
      const prep = await post<{ strategyId: string; tx: string }>('/api/autopilot/prepare', { owner, rule: parsed.rule, sourceText: text })
      const tx = VersionedTransaction.deserialize(Buffer.from(prep.tx, 'base64'))
      const bh = await connection.getLatestBlockhash('finalized')
      tx.message.recentBlockhash = bh.blockhash
      const signed = (await wallet.signTransaction(tx)) as VersionedTransaction
      const sig = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 5 })
      await connection.confirmTransaction({ signature: sig, ...bh }, 'confirmed')
      await post('/api/autopilot/activate', { strategyId: prep.strategyId, signature: sig })
      setParsed(null)
      await refresh()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const runNow = async (s: Strat) => {
    if (!signMessage) return setErr('Your wallet does not support message signing.')
    setErr(null)
    setBusy(`run:${s.id}`)
    try {
      const message = `PotBot Autopilot run ${s.id} ${new Date().toISOString()}`
      const sig = await signMessage(new TextEncoder().encode(message))
      await post('/api/autopilot/run', { strategyId: s.id, message, signature: Buffer.from(sig).toString('base64') })
      await refresh()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const revoke = async (s: Strat) => {
    if (!wallet || !pubkey) return
    setErr(null)
    setBusy(`revoke:${s.id}`)
    try {
      const usdc = new PublicKey(POT_INDEX_SETTINGS.usdcMint)
      const tx = new Transaction().add(
        createRevokeInstruction(getAssociatedTokenAddressSync(usdc, pubkey), pubkey),
        new TransactionInstruction({ programId: new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'), keys: [], data: Buffer.from(`potbot-autopilot|revoke|${s.id.slice(0, 8)}`) }),
      )
      tx.feePayer = pubkey
      const bh = await connection.getLatestBlockhash('finalized')
      tx.recentBlockhash = bh.blockhash
      const signed = await wallet.signTransaction(tx)
      const sig = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 5 })
      await connection.confirmTransaction({ signature: sig, ...bh }, 'confirmed')
      await post('/api/autopilot/revoke', { strategyId: s.id, signature: sig })
      await refresh()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // Copilot
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState<Answer[]>([])
  const activeForPot = strats.find((s) => s.pot_mint === potMint && s.status === 'active')
  const ask = async (q: string) => {
    if (!q.trim() || !potMint) return
    setBusy('ask')
    setQuestion('')
    try {
      const a = await post<Answer>('/api/autopilot/copilot', { question: q, potMint, strategyId: activeForPot?.id })
      setAnswers((prev) => [{ ...a, q }, ...prev].slice(0, 8))
    } catch (e) {
      setAnswers((prev) => [{ q, answer: `Couldn't answer: ${(e as Error).message}`, source: 'error' }, ...prev])
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <p className="font-mono text-xs uppercase tracking-widest text-pot-green">Pot Autopilot · devnet</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-[-0.02em] text-white sm:text-4xl">Your rule. The agent runs it. It never decides for you.</h1>
        <p className="mt-3 max-w-3xl text-[15px] text-pot-muted">
          Write a recurring deposit into a pot in plain words. The agent turns it into a strict rule, checks live CoinGecko data before every run, deposits through the
          pot program in one atomic Solana transaction and explains every step. Your wallet approves a capped USDC allowance once, and you can revoke it any time.
        </p>
        <p className="mt-3 max-w-3xl rounded-xl border border-pot-border bg-pot-card px-4 py-3 text-[13px] text-pot-muted">{DISCLAIMER}</p>
      </header>

      {err && <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{err}</div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
        <section className="space-y-6">
          {/* 1. Rule */}
          <div className="card p-5">
            <h2 className="font-display text-lg font-semibold text-white">1. Write your rule</h2>
            <label className="mt-4 block text-xs uppercase tracking-wider text-pot-muted">Pot</label>
            <select className="input mt-1" value={potMint} onChange={(e) => setPotMint(e.target.value)}>
              {live.map((p) => (
                <option key={p.indexMint.toBase58()} value={p.indexMint.toBase58()}>
                  {p.name} (${p.symbol})
                </option>
              ))}
            </select>
            <label className="mt-4 block text-xs uppercase tracking-wider text-pot-muted">Your rule, in your words</label>
            <textarea className="input mt-1 min-h-[90px]" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
            <div className="mt-2 flex flex-wrap gap-2">
              {EXAMPLES.map((x) => (
                <button key={x} onClick={() => setText(x)} className="rounded-full border border-pot-border px-3 py-1 text-xs text-pot-muted hover:border-pot-muted">
                  {x.length > 48 ? x.slice(0, 46) + '…' : x}
                </button>
              ))}
            </div>
            <button className="btn-primary mt-4" onClick={readRule} disabled={!potMint || busy === 'parse'}>
              {busy === 'parse' ? 'Reading…' : 'Read my rule'}
            </button>

            {parsed && (
              <div className="mt-5 rounded-xl border border-pot-border bg-pot-dark p-4">
                {parsed.rule ? (
                  <>
                    <p className="text-xs uppercase tracking-wider text-pot-green">Preview · parsed by {parsed.parser === 'llm' ? 'Claude' : 'rules'} · checked against hard limits</p>
                    <p className="mt-2 text-[15px] text-white">{parsed.description?.replace('the pot', pot ? `$${pot.symbol}` : 'the pot')}</p>
                    {parsed.assumptions.length > 0 && (
                      <ul className="mt-3 list-disc pl-5 text-[13px] text-pot-amber">
                        {parsed.assumptions.map((a) => (
                          <li key={a}>{a}</li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-3 text-[13px] text-pot-muted">
                      Turning it on asks your wallet for one signature: a USDC allowance of {parsed.rule.totalCapUsdc} to this strategy&apos;s own agent address, plus a memo with the rule&apos;s hash. The
                      agent can never move more than that. One active rule per wallet (a token account has one allowance).
                    </p>
                    {owner ? (
                      <button className="btn-primary mt-4" onClick={turnOn} disabled={busy === 'approve'}>
                        {busy === 'approve' ? 'Waiting for wallet…' : `Approve ${parsed.rule.totalCapUsdc} USDC and turn on`}
                      </button>
                    ) : (
                      <div className="mt-4">
                        <ConnectButton />
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs uppercase tracking-wider text-pot-amber">Can&apos;t build a rule</p>
                    <ul className="mt-2 list-disc pl-5 text-[14px] text-white">
                      {parsed.errors.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 2. My strategies */}
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-white">2. Your Autopilot</h2>
              {allowance && <span className="font-mono text-xs text-pot-muted">USDC balance {allowance.balanceUsdc} · allowance {allowance.amountUsdc}</span>}
            </div>
            {!owner && <p className="mt-3 text-sm text-pot-muted">Connect a wallet to see your rules.</p>}
            {owner && !strats.length && <p className="mt-3 text-sm text-pot-muted">No rules yet. Need devnet USDC? Use the faucet on any <Link className="underline" href="/portfolios">POTfolio page</Link>.</p>}
            <div className="mt-4 space-y-4">
              {strats.map((s) => (
                <div key={s.id} className="rounded-xl border border-pot-border bg-pot-dark p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${s.status === 'active' && s.onChainActive ? 'bg-pot-green/15 text-pot-green' : 'bg-pot-border text-pot-muted'}`}>
                      {s.status === 'active' && !s.onChainActive ? 'allowance gone' : s.status}
                    </span>
                    <a className="font-mono text-xs text-pot-muted underline" href={explorerAddress(s.agent)} target="_blank" rel="noreferrer">
                      agent {s.agent.slice(0, 4)}…{s.agent.slice(-4)}
                    </a>
                    {s.approve_sig && (
                      <a className="font-mono text-xs text-pot-muted underline" href={explorerTx(s.approve_sig)} target="_blank" rel="noreferrer">
                        approve tx ↗
                      </a>
                    )}
                  </div>
                  <p className="mt-2 text-[14px] text-white">{s.description}</p>
                  <p className="mt-1 font-mono text-xs text-pot-muted">
                    spent {s.budget.spentTotal} · left {s.budget.remainingTotal}
                    {s.budget.remainingThisMonth !== null ? ` · left this month ${s.budget.remainingThisMonth}` : ''}
                    {s.nextRun ? ` · next run ${fmtTime(s.nextRun)}` : ''}
                  </p>
                  {s.status === 'active' && (
                    <div className="mt-3 flex gap-2">
                      <button className="btn-secondary !py-1.5 text-sm" onClick={() => runNow(s)} disabled={busy === `run:${s.id}`}>
                        {busy === `run:${s.id}` ? 'Running checks…' : 'Run now'}
                      </button>
                      <button className="btn-secondary !py-1.5 text-sm" onClick={() => revoke(s)} disabled={busy === `revoke:${s.id}`}>
                        {busy === `revoke:${s.id}` ? 'Revoking…' : 'Revoke allowance'}
                      </button>
                    </div>
                  )}
                  {s.runs.length > 0 && (
                    <ul className="mt-4 space-y-2 border-t border-pot-border pt-3">
                      {s.runs.map((r) => (
                        <li key={r.id} className="text-[13px]">
                          <details>
                            <summary className="cursor-pointer text-white">
                              <span className={r.status === 'executed' ? 'text-pot-green' : r.status === 'skipped' ? 'text-pot-amber' : 'text-red-300'}>{r.status}</span>
                              {' · '}
                              {r.slot.startsWith('manual:') ? 'manual run' : fmtTime(r.slot)}
                              {r.status === 'executed' ? ` · ${Number(r.amount_usdc)} USDC` : ''}
                              {r.signature && (
                                <a className="ml-2 underline text-pot-muted" href={explorerTx(r.signature)} target="_blank" rel="noreferrer">
                                  tx ↗
                                </a>
                              )}
                            </summary>
                            <p className="mt-1 text-pot-muted">{r.summary}</p>
                            {r.error && <p className="mt-1 font-mono text-xs text-red-300">{r.error}</p>}
                            {r.checks && (
                              <ul className="mt-2 grid gap-1">
                                {r.checks.map((c) => (
                                  <li key={c.name} className="flex gap-2 text-xs">
                                    <span className={c.pass ? 'text-pot-green' : 'text-red-300'}>{c.pass ? '✓' : '✗'}</span>
                                    <span className="text-pot-muted">{c.detail}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </details>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Copilot */}
        <aside className="card h-fit p-5 lg:sticky lg:top-6">
          <h2 className="font-display text-lg font-semibold text-white">Ask the Copilot</h2>
          <p className="mt-1 text-[13px] text-pot-muted">
            Explains {pot ? `$${pot.symbol}` : 'the pot'}, your rule and every run. Numbers come only from CoinGecko and Solana, checked one by one. No advice, no predictions.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {COPILOT_CHIPS.map((c) => (
              <button key={c} onClick={() => ask(c)} className="rounded-full border border-pot-border px-3 py-1 text-xs text-pot-muted hover:border-pot-muted" disabled={busy === 'ask'}>
                {c}
              </button>
            ))}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              ask(question)
            }}
          >
            <input className="input !py-2 text-sm" placeholder="Ask about this pot…" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={600} />
            <button className="btn-primary !px-4 !py-2 text-sm" disabled={busy === 'ask'}>
              {busy === 'ask' ? '…' : 'Ask'}
            </button>
          </form>
          <div className="mt-4 space-y-4">
            {answers.map((a, i) => (
              <div key={i} className="rounded-xl border border-pot-border bg-pot-dark p-3">
                <p className="text-xs text-pot-muted">{a.q}</p>
                <p className="mt-1 text-[14px] leading-relaxed text-white">{a.answer}</p>
                <p className="mt-2 font-mono text-[11px] text-pot-muted">
                  {a.source === 'guardrail' ? 'guardrail: refused before any model call' : a.source === 'llm' ? 'Claude, numbers verified against data' : a.source === 'template' ? 'built from data' : a.source}
                </p>
                {a.facts && a.facts.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-[11px] text-pot-muted">data used ({a.facts.length})</summary>
                    <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-pot-muted">
                      {a.facts.slice(0, 40).map((f) => (
                        <li key={f.label}>
                          {f.label}: {f.value}
                          {f.unit === 'pct' ? '%' : f.unit === 'usd' ? ' USD' : f.unit === 'usdc' ? ' USDC' : ''} · {f.source}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
          </div>
          <p className="mt-4 text-[11px] text-pot-muted">
            Market data by{' '}
            <a className="underline" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko
            </a>
            .
          </p>
        </aside>
      </div>
      <AgentLog pots={pots.data ?? []} />
    </div>
  )
}

/** Public agent log: every run the agent made, with what it decided and the transaction. */
function AgentLog({ pots }: { pots: { indexMint: { toBase58(): string }; symbol: string }[] }) {
  const [runs, setRuns] = useState<{ at: string; status: string; amountUsdc: number; summary: string | null; signature: string | null; potMint: string; owner: string }[] | null>(null)
  useEffect(() => {
    fetch('/api/autopilot/runs').then((r) => r.json()).then((j) => setRuns(j.runs ?? [])).catch(() => setRuns([]))
  }, [])
  if (!runs || runs.length === 0) return null
  const sym = (m: string) => pots.find((p) => p.indexMint.toBase58() === m)?.symbol ?? m.slice(0, 4)
  return (
    <section className="card mt-6 p-5">
      <h2 className="font-display text-lg font-semibold text-white">Agent log</h2>
      <p className="mt-1 text-sm text-pot-muted">Every run the agent made, for every wallet: what it checked, what it did, and the Solana transaction. Each transaction carries a memo with the rule&apos;s hash.</p>
      <ul className="mt-4 divide-y divide-pot-border text-sm">
        {runs.map((r, i) => (
          <li key={`${r.at}-${i}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
            <span className="font-mono text-xs tabular-nums text-pot-muted">{new Date(r.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
            <span className={`rounded-full border px-2 py-0.5 text-xs ${r.status === 'executed' ? 'border-pot-green/50 text-pot-green' : r.status === 'skipped' ? 'border-pot-border text-pot-muted' : 'border-red-500/40 text-red-300'}`}>{r.status}</span>
            <span className="text-white">{r.status === 'executed' ? `${r.amountUsdc} USDC into $${sym(r.potMint)}` : `$${sym(r.potMint)}`}</span>
            <span className="font-mono text-xs text-pot-muted">for {r.owner}</span>
            {r.signature && (
              <a className="ml-auto text-xs text-white underline underline-offset-4" href={`https://explorer.solana.com/tx/${r.signature}?cluster=devnet`} target="_blank" rel="noreferrer">tx</a>
            )}
            {r.summary && <span className="basis-full text-xs text-pot-muted">{r.summary}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
