import type { ReactNode } from 'react'
import Link from 'next/link'
import { PageHeader } from '@/components/PageHeader'

/** Shared layout for /terms and /privacy: header, last-updated line, numbered sections. */
export function LegalPage({ eyebrow, title, lede, updated, children }: { eyebrow: string; title: string; lede: ReactNode; updated: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <PageHeader eyebrow={eyebrow} title={title} lede={lede} />
      <p className="-mt-4 font-mono text-xs uppercase tracking-[0.14em] text-pot-muted">Last updated {updated}</p>
      <div className="mt-6 space-y-10">{children}</div>
      <p className="mt-14 border-t border-pot-border pt-6 text-sm text-pot-muted">
        Questions: <a href="mailto:hello@potbot.fun" className="text-white underline underline-offset-4">hello@potbot.fun</a>. See also{' '}
        <Link href="/terms" className="text-white underline underline-offset-4">Terms of Use</Link>,{' '}
        <Link href="/privacy" className="text-white underline underline-offset-4">Privacy</Link> and{' '}
        <Link href="/security" className="text-white underline underline-offset-4">Security</Link>.
      </p>
    </div>
  )
}

export function LegalSection({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section id={`s${n}`} className="scroll-mt-28">
      <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white">
        <span className="mr-2 font-mono text-base text-pot-accent">{String(n).padStart(2, '0')}</span>
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-pot-muted [&_li]:pl-1 [&_strong]:text-white [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">{children}</div>
    </section>
  )
}
