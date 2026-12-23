import type { ReactNode } from 'react'
import { cx } from './cx'
import { InlineIcon as Icon } from './icons'

type FoldSectionProps = {
  /** For a link to the section (`#id`); its title's id is `<id>-titulo`. */
  id: string
  title: string
  /** What it holds, under the title: shown folded and open. */
  summary?: string
  /** Open from the start: the default (#1044). */
  open?: boolean
  /** A card around it; off, the rule above. */
  boxed?: boolean
  children: ReactNode
}

// A section card that folds (#938): its title, a line of what it holds, and the drawn chevron, turned up while open,
// as the FoldRow; a tap anywhere on the head folds it. For a page's sections that are set once and seldom changed
// (the Casa's Serviços, Coleção and Estatísticas). They start open (#1044): folded, each one was a hidden third tap,
// and the owner wants no hidden menus; she folds what she does not need. It stays a region named by its title while
// folded. `boxed={false}` is for a section whose insides are cards of their own (the Estatísticas' slips): no card
// around them, only the rule above the head.

export function FoldSection({
  id,
  title,
  summary,
  open = true,
  boxed = true,
  children,
}: FoldSectionProps) {
  const heading = `${id}-titulo`
  return (
    <section
      id={id}
      aria-labelledby={heading}
      className={cx(
        'scroll-mt-4',
        boxed
          ? 'rounded-md border border-line bg-raised'
          : 'border-t border-line',
      )}
    >
      <details open={open}>
        <summary
          className={cx(
            'flex min-h-control cursor-pointer list-none items-center justify-between gap-2.5 select-none [&::-webkit-details-marker]:hidden',
            boxed ? 'p-3.5' : 'py-3',
          )}
        >
          <span className="flex min-w-0 flex-col gap-1">
            <h2 id={heading} className="text-title-m">
              {title}
            </h2>
            {summary && (
              <span className="text-caption text-pretty text-fg-2">
                {summary}
              </span>
            )}
          </span>
          {/* Only its own fold turns it: a fold inside would match too. */}
          <Icon
            name="chevron"
            className="size-[18px] shrink-0 text-fg-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
          />
        </summary>
        <div
          className={cx(
            'flex flex-col gap-3',
            boxed ? 'px-3.5 pb-3.5' : 'pb-3',
          )}
        >
          {children}
        </div>
      </details>
    </section>
  )
}
