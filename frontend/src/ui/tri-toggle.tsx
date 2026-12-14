import { AppLink } from '#/ui/app-link'
import type { MouseEvent } from 'react'
import { cx } from './ds/cx'

// The toggle triplo (#1543): a filter of three states right in the filter
// row, one tap each and no menu ("Tanto faz · Já vi · Não vi"). Each state
// is a link, so it works before the JavaScript and a state is an address;
// with `go`, a tap stays on the page. The state on is lifted and heavier,
// on the velvet's tint when it is not the first ("Tanto faz", the filter
// off), and says so with `aria-current`, not by tone alone.

export type TriToggleOption = {
  readonly key: string
  readonly label: string
  readonly href: string
  readonly current: boolean
}

export function TriToggle({
  label,
  options,
  go,
  dense = false,
}: {
  /** What the filter is about, for the screen reader. */
  label: string
  /** Three states, the first the filter off. */
  options: readonly TriToggleOption[]
  /** With the JavaScript, goes to the state `key` in place. */
  go?: (key: string) => void
  /** Narrower states, for a row that keeps one line on a phone (#1646). */
  dense?: boolean
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex shrink-0 rounded-sm border-(length:--border-width-stroke) border-line-strong bg-sunken font-ui"
    >
      {options.map((option, i) => (
        <AppLink
          key={option.key}
          href={option.href}
          aria-current={option.current ? 'true' : undefined}
          onClick={go && inPlace(go, option.key)}
          className={cx(
            'flex min-h-11 items-center rounded-xs text-control-s whitespace-nowrap no-underline transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
            dense ? 'px-2' : 'px-3',
            !option.current && 'text-fg-2 hover:text-fg',
            option.current &&
              (i === 0
                ? 'bg-lifted font-bold text-fg'
                : 'bg-brand-tint font-bold text-brand-ink'),
          )}
        >
          {option.label}
        </AppLink>
      ))}
    </div>
  )
}

/** A plain click goes in place; with a modifier key, the browser does
 * what it always does (a new tab, a new window). */
function inPlace(go: (key: string) => void, key: string) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    go(key)
  }
}
