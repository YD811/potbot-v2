'use client'

import { useEffect, useState } from 'react'

export type DocsSection = { id: string; label: string }

/** Which section is on screen: the last one whose top has passed the header. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0])
  useEffect(() => {
    const onScroll = () => {
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 140) current = id
      }
      setActive(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [ids])
  return active
}

/** Docs navigation: a sticky sidebar on desktop, one dropdown under the header on phones. */
export function DocsNav({ sections }: { sections: DocsSection[] }) {
  const active = useActiveSection(sections.map(s => s.id))
  return (
    <>
      <nav aria-label="Docs sections" className="sticky top-28 hidden max-h-[calc(100vh-8rem)] overflow-y-auto lg:block">
        <p className="mb-3 font-mono text-xs uppercase tracking-[0.12em] text-pot-muted">Docs</p>
        <ul className="space-y-0.5 border-l border-pot-border">
          {sections.map(s => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                aria-current={active === s.id ? 'location' : undefined}
                className={`-ml-px block border-l-2 py-2 pl-4 pr-2 text-base transition ${active === s.id ? 'border-pot-accent font-semibold text-pot-ink' : 'border-transparent text-pot-muted hover:text-pot-ink'}`}
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="sticky top-[5.4rem] z-30 -mx-4 border-b border-pot-border bg-pot-dark px-4 py-2 lg:hidden">
        <label className="flex items-center gap-3 text-sm text-pot-muted">
          <span className="shrink-0">Section</span>
          <select
            value={active}
            onChange={e => { document.getElementById(e.target.value)?.scrollIntoView({ block: 'start' }); history.replaceState(null, '', `#${e.target.value}`) }}
            className="min-h-[44px] w-full rounded-full border border-pot-border bg-pot-card px-4 text-base text-white"
          >
            {sections.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
      </div>
    </>
  )
}
