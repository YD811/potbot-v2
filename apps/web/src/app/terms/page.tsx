import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage, LegalSection } from '@/components/LegalPage'

export const metadata: Metadata = {
  title: 'Terms of Use',
  description: 'The terms for using potbot.fun, app.potbot.fun, BAG and POTfolios: non-custodial software, your own keys, real risk, no advice.',
  alternates: { canonical: '/terms' },
}

const UPDATED = 'December 20, 2026'

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Terms of Use"
      updated={UPDATED}
      lede="Plain words first. PotBot is open-source software that talks to programs on Solana. You keep your keys and sign every transaction yourself. Crypto is risky and you can lose money. Nothing here is advice."
    >
      <LegalSection n={1} title="Who we are and what these terms cover">
        <p>
          PotBot is built by a small team based in Amsterdam, the Netherlands. These terms cover the websites potbot.fun and app.potbot.fun, the
          PotBot web app, the public API and MCP server, and any PotBot mobile or Telegram client that links here (together, &ldquo;the
          Interface&rdquo;). By using the Interface you agree to these terms. If you do not agree, do not use it.
        </p>
      </LegalSection>

      <LegalSection n={2} title="What PotBot is, and what it is not">
        <ul>
          <li><strong>Software, not a custodian.</strong> PotBot never holds your private keys or your funds. You connect your own wallet and approve every transaction in it.</li>
          <li><strong>BAG</strong> builds a set of swaps through Jupiter. The assets you buy go straight to your own wallet. BAG holds nothing.</li>
          <li><strong>POTfolios</strong> are baskets held by the open-source <code>pot_index</code> program on Solana. The program has no instruction that lets anyone, including PotBot or the basket creator, withdraw the assets. You exit by redeeming your token for the assets or for USDC.</li>
          <li><strong>Not a broker, bank, exchange, fund manager or adviser.</strong> PotBot does not take orders on your behalf, does not pool your money off-chain and does not manage money for you.</li>
          <li><strong>No yield is promised.</strong> A basket token follows the value of what is inside it, up or down. Any future feature that earns income will be described separately before it goes live.</li>
        </ul>
      </LegalSection>

      <LegalSection n={3} title="Stage of the product">
        <p>
          BAG is an unaudited beta on Solana mainnet with a limit per buy. POTfolios run on Solana devnet with test tokens that have no value; they open on
          mainnet only after an external audit, with caps. The current state is always on the <Link href="/status" className="text-white underline underline-offset-4">Status</Link> page
          and the security work on the <Link href="/security" className="text-white underline underline-offset-4">Security</Link> page.
        </p>
      </LegalSection>

      <LegalSection n={4} title="Your responsibilities">
        <ul>
          <li>You are responsible for your wallet, your keys, your seed phrase and every transaction you sign. Lost keys cannot be recovered by us.</li>
          <li>Check each transaction in your wallet before you sign it. Blockchain transactions are final.</li>
          <li>You are responsible for knowing whether using PotBot is allowed where you live, and for any taxes on your activity.</li>
          <li>You will not use the Interface to break the law, launder money, evade sanctions, attack the Interface or the programs, or harm other users.</li>
          <li>If you create a basket, you are responsible for its name, description and choice of assets. Do not impersonate others or mislead holders.</li>
        </ul>
      </LegalSection>

      <LegalSection n={5} title="Who may not use PotBot">
        <p>
          You may not use the Interface if you are a person or entity targeted by sanctions, or if you are located in a country or region under
          comprehensive sanctions. Some assets, such as tokenized stocks, are offered by their issuers only to people in certain countries; their
          issuers&apos; rules apply on top of these terms. We may block access from any location or address to meet legal obligations.
        </p>
      </LegalSection>

      <LegalSection n={6} title="Risks you accept">
        <ul>
          <li><strong>Market risk.</strong> Prices of crypto and tokenized assets move fast. You can lose some or all of what you put in. Past performance says nothing about the future.</li>
          <li><strong>Smart contract risk.</strong> Programs can contain bugs, even after reviews and audits.</li>
          <li><strong>Third-party risk.</strong> PotBot relies on others we do not control: Solana, wallets, Jupiter and the venues it routes to, price sources such as CoinGecko and Pyth, RPC providers and token issuers. Any of them can fail, change or stop.</li>
          <li><strong>Asset risk.</strong> A token issuer can pause, freeze or change its token. Tokenized stocks and gold depend on their issuer and its custodian.</li>
          <li><strong>Network risk.</strong> Congestion, fees, outages and slippage can change what you receive.</li>
          <li><strong>Regulatory risk.</strong> Rules for crypto assets are changing and may affect what the Interface can offer.</li>
        </ul>
      </LegalSection>

      <LegalSection n={7} title="Fees">
        <p>
          Fees are shown before you sign. BAG adds an integrator fee to each Jupiter swap. POTfolios charge entry, exit and conversion fees set in the
          program; the current numbers are on the <Link href="/docs" className="text-white underline underline-offset-4">Docs</Link> page. Solana network fees are paid to the network, not to us.
        </p>
      </LegalSection>

      <LegalSection n={8} title="No advice">
        <p>
          Nothing on the Interface, in our posts, in the Garden, in Autopilot or Copilot, or from any AI feature is investment, financial, legal or tax
          advice, or a recommendation to buy or sell anything. Baskets made by creators are their ideas, not ours. Do your own research and decide for
          yourself. Nothing on the Interface is an offer of securities.
        </p>
      </LegalSection>

      <LegalSection n={9} title="Open source and the Interface">
        <p>
          The code is published on <a href="https://github.com/YD811/potbot-v2" target="_blank" rel="noopener noreferrer" className="text-white underline underline-offset-4">GitHub</a> under
          the MIT license, which governs the code. The PotBot name, logo and artwork are ours; please do not use them to suggest you are PotBot.
          We may change, pause or stop any part of the Interface at any time. The on-chain programs keep working without it, and exits never depend on it.
        </p>
      </LegalSection>

      <LegalSection n={10} title="No warranty and limits on liability">
        <p>
          The Interface is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any kind. To the extent the law allows,
          PotBot and its contributors are not liable for losses from using or not being able to use the Interface, from market moves, from bugs, or from
          third parties. Nothing in these terms limits liability that cannot be limited by law, or any rights you have as a consumer that cannot be waived.
        </p>
      </LegalSection>

      <LegalSection n={11} title="Changes and contact">
        <p>
          We will update these terms as the product changes, for example when POTfolios open on mainnet. The date at the top shows the latest version.
          Continuing to use the Interface after a change means you accept it. Questions about these terms: hello@potbot.fun. Security reports:
          security@potbot.fun.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
