import type { ReactNode } from 'react'

// The rental slip (DESIGN.md, Ficha da última Sessão): `surface` with a 1px `rule`, 12px radius, and a header set off
// from the rest by a rule (the stub). The stub holds the title in Archivo 800 13px capitals `ink-2` with a short
// aside at the right. A `lead` under the stub says what the slip holds. The screens that sum something up use it.

export function Slip({
  id,
  title,
  aside,
  lead,
  children,
}: {
  id: string
  title: string
  aside?: ReactNode
  lead?: string
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 scroll-mt-2xl flex-col gap-lg rounded-card border border-rule bg-surface px-xl pt-2xl pb-xl"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-sm gap-y-2xs border-b border-rule pb-md">
        <h2
          id={id}
          className="font-display text-slip-title text-ink-2 uppercase"
        >
          {title}
        </h2>
        {aside !== undefined && (
          <span className="text-meta text-ink-2 tabular-nums">{aside}</span>
        )}
      </header>
      {lead && <p className="text-meta text-ink-2">{lead}</p>}
      {children}
    </section>
  )
}
