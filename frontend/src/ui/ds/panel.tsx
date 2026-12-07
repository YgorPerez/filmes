import type { ReactNode } from 'react'

// A panel (#994): one part of a screen on the raised tone, split from the
// canvas by a 1px line, with its title in title-m and, at the right, a
// short aside (a count, a date). A lead under the title says what the
// panel holds. A panel that stands for one thing of a list (a Sessão) is
// an `article` and brings its own `head`.

type Head =
  | { id: string; title: string; aside?: ReactNode; head?: never }
  | { head: ReactNode; id?: never; title?: never; aside?: never }

export function Panel({
  lead,
  as: Tag = 'section',
  children,
  ...head
}: Head & {
  lead?: ReactNode
  as?: 'section' | 'article'
  children: ReactNode
}) {
  return (
    <Tag
      aria-labelledby={head.id}
      className="flex min-w-0 scroll-mt-4 flex-col gap-4 rounded-md border border-line bg-raised p-4 font-ui text-fg"
    >
      {head.head === undefined ? (
        <header className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <h2 id={head.id} className="text-title-m text-balance">
            {head.title}
          </h2>
          {head.aside !== undefined && (
            <span className="text-caption text-fg-2 tabular-nums">
              {head.aside}
            </span>
          )}
        </header>
      ) : (
        head.head
      )}
      {lead && <p className="-mt-2 text-body-m text-fg-2">{lead}</p>}
      {children}
    </Tag>
  )
}
