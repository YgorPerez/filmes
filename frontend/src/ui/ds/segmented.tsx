import {
  DESTINATIONS,
  type Destination as Tab,
} from '@filmes/finder/navigation'
import { homeLink } from '@filmes/finder/home-link'
import { useId, type MouseEvent, type ReactNode } from 'react'
import { cx } from './cx'
import { AppLink } from './button'
import { fadeOf, useHiddenEdges } from './hidden-edges'
import { Icon, InlineIcon } from './icons'
import { formButtonClass, PRESSED_PILL } from './button-class'
import { MarkText } from './option'
import { Logo } from './logo'
import { RadioGroup, RadioGroupItem } from '../shadcn/radio-group'

// The segmented control (#986): two to four choices of one kind, side by side, one always on (Filmes · Séries, Lista
// · Grade). It is a group of radios, so the arrows move between them and the screen reader says "1 de 2". The chosen
// one is lifted onto the raised surface with its name in the heavier weight, the rest sit in the sunken track. It is
// shadcn's RadioGroup (`shadcn/radio-group.tsx`); with a `name`, it goes in the form as a radio of that name would.

export function Segmented<V extends string>({
  label,
  options,
  value,
  onChange,
  name,
  showLabel = false,
  onReselect,
}: {
  /** What the choice is about, for the screen reader. */
  label: string
  /** Shows `label` above the track, as a field shows its label. */
  showLabel?: boolean
  onReselect?: () => void
  options: readonly { value: V; label: string }[]
  value: V
  onChange: (value: V) => void
  /** The form field, when the choice goes in a form. */
  name?: string
}) {
  const labelId = useId()
  const group = (
    <RadioGroup
      aria-label={showLabel ? undefined : label}
      aria-labelledby={showLabel ? labelId : undefined}
      name={name}
      value={value}
      onValueChange={(next) => onChange(next as V)}
      className="inline-flex w-full rounded-md bg-sunken p-1 font-ui"
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <RadioGroupItem
            key={o.value}
            value={o.value}
            onClick={on ? onReselect : undefined}
            className={cx(
              'flex min-h-10 flex-1 items-center justify-center rounded-sm px-3 text-control-s transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
              on ? 'bg-lifted font-bold text-fg' : 'text-fg-2 hover:text-fg',
            )}
          >
            {o.label}
          </RadioGroupItem>
        )
      })}
    </RadioGroup>
  )
  if (!showLabel) return group
  return (
    <div className="font-ui text-fg">
      <p id={labelId} className="mb-1.5 text-control-s">
        {label}
      </p>
      {group}
    </div>
  )
}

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
        </AppLink>
      ))}
    </nav>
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

// Bottom tabs on a phone, the same links in the wide header.
export type { Tab }

/** The bar alone says which tab is current. A tab inside a layout the
 * navigation leaves (Hoje's, on the way to an open page, #2061) keeps the
 * router's old address until the new page arrives, and the router marks
 * its link current against it; this takes that mark off. */
const notCurrent = (link: HTMLAnchorElement | null) => {
  link?.removeAttribute('aria-current')
}

type TabBarProps = {
  /** The tab the screen belongs to; none on a screen outside the shell. */
  current?: Tab
  hrefs: Partial<Record<Tab, string>>
  shared?: boolean
}

export function TabBar({ current, hrefs, shared }: TabBarProps) {
  return (
    <nav
      aria-label="Principal"
      className={cx(
        'fixed inset-x-0 bottom-0 z-10 border-t border-line bg-raised pb-safe-bottom font-ui min-[900px]:sticky min-[900px]:top-0 min-[900px]:bottom-auto min-[900px]:border-t-0 min-[900px]:pb-0',
        !shared && 'min-[900px]:border-b',
      )}
    >
      <div className="mx-auto flex max-w-[1040px] min-[900px]:h-16 min-[900px]:items-center min-[900px]:gap-2 min-[900px]:px-4">
        {!shared && (
          <AppLink
            href={homeLink.href}
            aria-label={homeLink.label}
            className="mr-6 hidden min-h-11 items-center rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink min-[900px]:inline-flex"
          >
            <Logo height={24} />
          </AppLink>
        )}
        <ul className="flex flex-1 min-[900px]:flex-none min-[900px]:gap-1">
          <TabLinks current={current} hrefs={hrefs} shared={shared} />
        </ul>
      </div>
    </nav>
  )
}

function TabLinks({ current, hrefs, shared }: TabBarProps) {
  return DESTINATIONS.map((tab) => {
    const href = hrefs[tab.id]
    if (!href) return null
    const here = tab.id === current
    return (
      <li key={tab.id} className="flex-1 min-[900px]:flex-none">
        <AppLink
          href={href}
          data-reload={shared || undefined}
          data-tab={tab.id}
          aria-current={here ? 'page' : undefined}
          ref={here ? undefined : notCurrent}
          className={cx(
            'relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-tab-label no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
            'min-[900px]:min-h-11 min-[900px]:flex-row min-[900px]:gap-2 min-[900px]:rounded-sm min-[900px]:px-3 min-[900px]:text-control-m',
            here
              ? 'text-brand-ink min-[900px]:bg-brand-tint'
              : // The hover only on the top bar: on a phone a tap
                // left it on, and the tab she did not pick read as
                // bold beside the current one (#1462).
                'text-fg-2 min-[900px]:hover:text-fg',
          )}
        >
          {here && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-[3px] w-8 rounded-b-full bg-brand-ink min-[900px]:hidden"
            />
          )}
          <Icon name={tab.icon} size={24} className="min-[900px]:size-5" />
          {tab.label}
        </AppLink>
      </li>
    )
  })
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
