import type { MouseEvent } from 'react'
import { cx } from './cx'

// The segmented control as links (#992): two to four views of one page
// (Filmes · Séries, Data · Nota prevista), each its own address, so the
// choice works before the JavaScript and a view is a link. It looks like
// `segmented.tsx`: the sunken track, the current one lifted and heavier,
// and says which is current with `aria-current`, not by tone alone. `go`
// opens a view without loading the page again.

export function SegmentedLinks({
  label,
  options,
  go,
}: {
  /** What the choice is about, for the screen reader. */
  label: string
  options: readonly {
    href: string
    label: string
    current: boolean
  }[]
  /** With the JavaScript, opens the view at `href` in place. */
  go?: (href: string) => void
}) {
  return (
    <nav
      aria-label={label}
      className="flex w-full rounded-md bg-sunken p-1 font-ui"
    >
      {options.map((o) => (
        <a
          key={o.href}
          href={o.href}
          aria-current={o.current ? 'page' : undefined}
          onClick={
            go &&
            ((event: MouseEvent<HTMLAnchorElement>) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return
              event.preventDefault()
              go(o.href)
            })
          }
          className={cx(
            'flex min-h-11 flex-1 items-center justify-center rounded-sm px-3 text-control-s no-underline transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
            o.current
              ? 'bg-lifted font-bold text-fg'
              : 'text-fg-2 hover:text-fg',
          )}
        >
          {o.label}
        </a>
      ))}
    </nav>
  )
}
