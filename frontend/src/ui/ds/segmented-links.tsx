import { type MouseEvent, type ReactNode } from 'react'
import { cx } from './cx'
import { AppLink } from './button'
import { fadeOf, useHiddenEdges } from './hidden-edges'
import { InlineIcon } from './icons'
import { formButtonClass, PRESSED_PILL } from './button-class'
import { MarkText } from './option'

// The segmented control as links (#992): two to four views of one page (Filmes · Séries, Data · Nota prevista), each
// its own address, so the choice works before the JavaScript and a view is a link. It looks like `segmented.tsx`: the
// sunken track, the current one lifted and heavier, and says which is current with `aria-current`, not by tone alone.
// `go` opens a view without loading the page again. With `scroll`, more views than the phone's width holds keep one
// line and the track scrolls sideways, so they never wrap into a second row of buttons (#1044). With `route`, the
// router opens a view of the same path (#1041). A scrolling track fades at the edge that hides more views, and opens
// with the current one in sight (#1098): "Con…" clipped at 390px read as the end of the row.

export function SegmentedLinks({
  label,
  options,
  go,
  scroll = false,
  route = false,
}: {
  /** What the choice is about, for the screen reader. */
  label: string
  options: readonly {
    href: string
    label: string
    /** How many the view holds, after its name; none while zero. */
    count?: number
    current: boolean
  }[]
  /** With the JavaScript, opens the view at `href` in place. */
  go?: (href: string) => void
  /** Each view as wide as its name, the track scrolling sideways. */
  scroll?: boolean
  /**
   * Views of the same path that the router opens too (`data-route`,
   * #1041), when there is no `go`.
   */
  route?: boolean
}) {
  const { ref, edges } = useHiddenEdges(scroll)
  return (
    <nav
      ref={ref}
      aria-label={label}
      data-more={edges || undefined}
      style={fadeOf(edges)}
      className={cx(
        'flex w-full rounded-md bg-sunken p-1 font-ui',
        scroll && 'overflow-x-auto',
      )}
    >
      {options.map((o) => (
        <AppLink
          key={o.href}
          href={o.href}
          data-route={route || undefined}
          aria-current={o.current ? 'page' : undefined}
          onClick={go && openInPlace(go, o.href)}
          className={linkClass(scroll, o.current)}
        >
          {o.label}
          <Count of={o.count} />
        </AppLink>
      ))}
    </nav>
  )
}

function Count({ of }: { of?: number }) {
  if (!of) return null
  return (
    <>
      {' '}
      <span className="ml-1 font-normal text-fg-2 tabular-nums">{of}</span>
    </>
  )
}

/** A plain click opens the view in place; with a modifier key, the
 * browser does what it always does (a new tab, a new window). */
function openInPlace(go: (href: string) => void, href: string) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    go(href)
  }
}

function linkClass(scroll: boolean, current: boolean) {
  return cx(
    'flex min-h-11 flex-1 items-center justify-center rounded-sm text-control-s no-underline',
    // A scrolling track is tighter, so Meu gosto's five tabs fit 390px.
    scroll ? 'shrink-0 px-2.5 whitespace-nowrap' : 'px-3',
    'transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
    current ? 'bg-lifted font-bold text-fg' : 'text-fg-2 hover:text-fg',
  )
}

// A pill that stays pressed (`aria-pressed`), shaped as a marked Option: the
// ✓ before the word while pressed, the same width pressed or not. And the
// centred block that puts what a button does under it, on a sheet's dark
// foot. The Cartaz's Nunca mais and the film sheet's Já vi, mas reveria are
// both.

export function PressedPill({
  pressed,
  onChange,
  children,
}: {
  pressed: boolean
  onChange: (pressed: boolean) => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={formButtonClass({
        variant: 'option',
        className: `gap-sm ${PRESSED_PILL}`,
      })}
    >
      {pressed && <InlineIcon name="check" className="size-4 shrink-0" />}
      <MarkText>{children}</MarkText>
    </button>
  )
}

/** A button with what it does under it; no hint, no line. */
export function ActionHint({
  hint,
  children,
}: {
  hint: string | null
  children: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-xs">
      {children}
      {hint !== null && (
        <p className="text-center text-meta text-case-ink-2">{hint}</p>
      )}
    </div>
  )
}
