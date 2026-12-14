import { AppLink } from './button'
import { type ReactNode, type PointerEvent, useId, useRef } from 'react'
import { Icon } from './icons'
import { cx } from './cx'

// A screen's title and, under it, what the screen is for: the title in Archivo 700, the lead in the system's 16px
// `ink-2`, up to 60ch.

export function PageHead({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="flex flex-col gap-xs">
      <h1 className="font-display text-page-title text-balance">{title}</h1>
      {lead && <p className="max-w-[60ch] text-pretty text-ink-2">{lead}</p>}
    </div>
  )
}

// A screen's head (#992): the way back to the tab's landing, the title and one line of what the screen is for. The
// way back is a plain link at the top left, 44px tall, so a screen whose own action bar hides the tabs on the phone
// still leads out. The title is the condensed display; `aside` holds the one thing that sits beside it (a count, a
// link).

export function PageHeader({
  title,
  lead,
  back,
  aside,
}: {
  title: string
  /** One line under the title. */
  lead?: ReactNode
  /** The landing it came from: its address and its name ("Explorar"). */
  back?: { href: string; label: string }
  aside?: ReactNode
}) {
  return (
    <header className="flex flex-col font-ui text-fg">
      {back && (
        <AppLink
          href={back.href}
          data-back=""
          className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-2 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          <Icon name="back" size={20} />
          {back.label}
        </AppLink>
      )}
      <div className="flex items-end justify-between gap-3">
        <h1 className="min-w-0 text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
          {title}
        </h1>
        {aside && <div className="shrink-0 pb-1">{aside}</div>}
      </div>
      {lead && (
        <p className="mt-1 max-w-[60ch] text-body-m text-pretty text-fg-2">
          {lead}
        </p>
      )}
    </header>
  )
}

// A screen under a tab (#994): the way back to the tab's landing at the top left (44px, always there, also when the
// screen has its own action bar), the title in the condensed display face, one line under it of what the screen is
// for, and the screen's own actions at the right of the title. The column is the app's (`max-w-page`, or
// `max-w-wide`), with the 16px gutter, on the room's canvas.
//
// A screen that has moved may still hold an old piece that other tabs share (a Pessoa's sections, the film search, a
// chart). `ds-bridge` (`bridge.css`) points the old colour and font names at the room's inside the screen, so those
// pieces read as the room until they move too.

export interface ScreenBack {
  href: string
  /** The place it goes back to ("Você"). */
  label: string
}

export function Screen({
  title,
  lead,
  back,
  actions,
  wide = false,
  children,
}: {
  title: string
  /** One line under the title: what the screen holds. */
  lead?: ReactNode
  back?: ScreenBack
  /** At the right of the title: a small action (Nova lista). */
  actions?: ReactNode
  /** The wide column, for a grid of posters or a chart. */
  wide?: boolean
  children: ReactNode
}) {
  return (
    <main className="ds-bridge bg-canvas font-ui text-fg">
      <div
        className={cx(
          'mx-auto flex flex-col gap-6 px-4 pt-2 pb-10 min-[900px]:pt-6',
          wide ? 'max-w-wide' : 'max-w-page',
        )}
      >
        <header className="flex flex-col gap-1">
          {back && <ScreenBackLink back={back} />}
          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
              {title}
            </h1>
            {actions && (
              <div className="flex shrink-0 gap-2 pt-1">{actions}</div>
            )}
          </div>
          {lead && (
            <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
              {lead}
            </p>
          )}
        </header>
        {children}
      </div>
    </main>
  )
}

/** The way back of a screen, alone: for a screen that draws its own head
 * (Meu gosto, with her name and the tabs under it). */
export function ScreenBackLink({ back }: { back: ScreenBack }) {
  return (
    <AppLink
      href={back.href}
      data-back=""
      className="-ml-3 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-3 pl-1 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-brand-ink"
    >
      <Icon name="back" size={22} />
      {back.label}
    </AppLink>
  )
}

// A panel (#994): one part of a screen on the raised tone, split from the canvas by a 1px line, with its title in
// title-m and, at the right, a short aside (a count, a date). A lead under the title says what the panel holds. A
// panel that stands for one thing of a list (a Sessão) is an `article` and brings its own `head`.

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

// The rental slip (DESIGN.md, Ficha da última Sessão): `surface` with a 1px `rule`, 12px radius, and a header set off
// from the rest by a rule (the stub). The stub holds the title in Archivo 800 13px capitals `ink-2` with a short
// aside at the right, or, on a Session's card, its own `head`. A `lead` under the stub says what the slip holds. The
// screens that sum something up use it.

type Stub =
  | { id: string; title: string; aside?: ReactNode; head?: never }
  | { head: ReactNode; id?: never; title?: never; aside?: never }

export function Slip({
  lead,
  as: Tag = 'section',
  children,
  ...stub
}: Stub & {
  lead?: string
  /** `article` when the slip stands for one thing of a list (a Session). */
  as?: 'section' | 'article'
  children: ReactNode
}) {
  return (
    <Tag
      aria-labelledby={stub.id}
      className="flex min-w-0 scroll-mt-2xl flex-col gap-lg rounded-card border border-rule bg-surface px-xl pt-2xl pb-xl"
    >
      {stub.head === undefined ? (
        <header className="flex flex-wrap items-baseline justify-between gap-x-sm gap-y-2xs border-b border-rule pb-md">
          <h2
            id={stub.id}
            className="font-display text-slip-title text-ink-2 uppercase"
          >
            {stub.title}
          </h2>
          {stub.aside !== undefined && (
            <span className="text-meta text-ink-2 tabular-nums">
              {stub.aside}
            </span>
          )}
        </header>
      ) : (
        <div className="border-b border-rule pb-md">{stub.head}</div>
      )}
      {lead && <p className="text-meta text-ink-2">{lead}</p>}
      {children}
    </Tag>
  )
}

// A word with a hint under it (DESIGN.md, Nota prevista): the word is a button whose name is `label`, and a native
// popover under it, running right, says `hint`. A tap or a click opens it (a tap outside or Esc closes it), and so
// does a mouse over it. The popover repeats the hint to the eye only: a screen reader hears it once, in the button's
// name. An invisible 44px box centred on the word takes the tap (#268). Without CSS anchor positioning (Firefox,
// Safari before 26) the popover is placed under the word by hand as it opens (`under`).

/** Where the browser cannot anchor the popover to its word, it would open
 * at the page's top left: there it goes under the word, from where the
 * word is on screen. */
const under = (popover: HTMLElement, word: HTMLElement) => {
  if (CSS.supports('anchor-name', '--hint')) return
  const { bottom, left } = word.getBoundingClientRect()
  popover.style.setProperty('position-area', 'none')
  popover.style.top = `${bottom}px`
  popover.style.left = `${left}px`
}

export function Hint({
  label,
  hint,
  children,
}: {
  /** The button's name: the word and the hint, for a screen reader. */
  label: string
  hint: string
  children: ReactNode
}) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const anchor = `--hint-${id.replaceAll(/[^\w-]/g, '')}`
  const hover = (open: boolean) => (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse')
      event.currentTarget.ownerDocument.getElementById(id)?.togglePopover(open)
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        popoverTargetAction="show"
        aria-label={label}
        onPointerEnter={hover(true)}
        onPointerLeave={hover(false)}
        style={{ anchorName: anchor }}
        className="relative cursor-pointer underline decoration-dotted underline-offset-2 after:absolute after:top-1/2 after:left-1/2 after:h-touch after:w-[max(100%,44px)] after:-translate-1/2 after:content-['']"
      >
        <span aria-hidden="true">{children}</span>
      </button>
      <span
        id={id}
        ref={(popover) => {
          if (!popover) return
          const place = () => {
            if (button.current) under(popover, button.current)
          }
          popover.addEventListener('beforetoggle', place)
          return () => popover.removeEventListener('beforetoggle', place)
        }}
        popover="auto"
        aria-hidden="true"
        style={{ positionAnchor: anchor }}
        className="inset-auto m-0 mt-1 w-max max-w-[calc(100vw-32px)] rounded-field border border-rule bg-surface px-sm py-xs text-meta text-ink [position-area:bottom_span-right] [position-try-fallbacks:flip-block]"
      >
        {hint}
      </span>
    </>
  )
}
