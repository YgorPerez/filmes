import type { ReactNode } from 'react'
import { mergeClasses } from './class-merge'
import { KitIcon as Icon } from './icon'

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

// A section card that folds (#938): its title, a line of what it holds,
// and the drawn × that turns into a + while folded, as the FoldRow; a tap
// anywhere on the head folds it. For a page's sections that are set once
// and seldom changed (the Casa's Serviços, Coleção and Estatísticas). They
// start open (#1044): folded, each one was a hidden third tap, and the
// owner wants no hidden menus; she folds what she does not need. It stays
// a region named by its title while folded. `boxed={false}` is for a section whose
// insides are cards of their own (the Estatísticas' slips): no card around
// them, only the rule above the head.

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
      className={mergeClasses(
        'scroll-mt-2xl',
        boxed
          ? 'rounded-card border border-rule bg-surface'
          : 'border-t border-dashed border-rule',
      )}
    >
      <details open={open}>
        <summary
          className={mergeClasses(
            'flex min-h-touch cursor-pointer list-none items-center justify-between gap-md select-none [&::-webkit-details-marker]:hidden',
            boxed ? 'p-xl' : 'py-lg',
          )}
        >
          <span className="flex min-w-0 flex-col gap-2xs">
            <h2 id={heading} className="font-display text-title">
              {title}
            </h2>
            {summary && (
              <span className="text-meta text-pretty text-ink-2">
                {summary}
              </span>
            )}
          </span>
          {/* Only its own fold turns it: a fold inside would match too. */}
          <Icon
            name="plus"
            className="size-[18px] shrink-0 text-ink-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-45"
          />
        </summary>
        <div
          className={mergeClasses(
            'flex flex-col gap-lg',
            boxed ? 'px-xl pb-xl' : 'pb-lg',
          )}
        >
          {children}
        </div>
      </details>
    </section>
  )
}
