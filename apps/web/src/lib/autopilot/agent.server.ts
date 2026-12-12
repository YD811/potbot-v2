/**
 * Agent keys.
 *
 * AUTOPILOT_AGENT_KEYPAIR is the master agent: it pays network fees and rent, nothing else.
 * Every strategy gets its OWN signing address, derived from the master secret and the strategy
 * id. The person approves an SPL allowance to that address only, so:
 *   - one strategy can never spend another strategy's allowance;
 *   - revoking one strategy is one `revoke` on one token account;
 *   - any index-token dust on that address belongs to exactly one person (swept back to them).
 * The derived address never holds USDC or index tokens beyond a single transaction.
 */
import crypto from 'node:crypto'
import { Keypair } from '@solana/web3.js'

const isDevnet = () => !(process.env.NEXT_PUBLIC_SOLANA_NETWORK ?? 'devnet').toLowerCase().startsWith('mainnet')

/**
 * The master agent. AUTOPILOT_AGENT_KEYPAIR when set. On devnet only, without it, a key derived
 * from the devnet operator key (its own address, it only pays fees), so the agent runs on every
 * deployment that has the operator. Mainnet always needs its own AUTOPILOT_AGENT_KEYPAIR.
 */
export function masterAgent(): Keypair {
  const secret = process.env.AUTOPILOT_AGENT_KEYPAIR
  if (secret) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)))
  const op = process.env.POT_INDEX_FAUCET_KEYPAIR
  if (op && isDevnet()) {
    return Keypair.fromSeed(crypto.createHash('sha256').update(Buffer.from(JSON.parse(op) as number[])).update('potbot-autopilot-master-devnet').digest())
  }
  throw new Error('AUTOPILOT_AGENT_KEYPAIR is not set')
}

export function hasAgent(): boolean {
  return !!process.env.AUTOPILOT_AGENT_KEYPAIR || (!!process.env.POT_INDEX_FAUCET_KEYPAIR && isDevnet())
}

export function strategyAgent(master: Keypair, strategyId: string): Keypair {
  const seed = crypto.createHash('sha256').update(Buffer.from(master.secretKey)).update('potbot-autopilot:' + strategyId).digest()
  return Keypair.fromSeed(seed)
}
