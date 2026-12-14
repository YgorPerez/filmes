import type { ReactNode } from 'react'
import { cx } from './cx'
import {
  InlineIcon as Icon,
  Icon as RowMenuIcon,
  Icon as LinkListIcon,
} from './icons'
import { MENU_PANEL } from './button-class'
import { closeOnOutside } from './sheet-behaviour'
import { AppLink } from './button'

// A fold with no box of its own (#274): a row of the touch height, its
// label and the drawn chevron, turned up while open, with a rule above it, as
// the import page's "Como baixar" rows and the queue's cards. For more of
// what a slip already shows, or a way that is not the recommended one,
// inside a slip, where a bordered fold would be a card inside a card. The
// → stays for links that leave the page.

export function FoldRow({
  id,
  name,
  summary,
  open,
  rule = true,
  className,
  onOpen,
  children,
}: {
  /** For a link to the fold (`#id`). */
  id?: string
  /** Folds of the same name open one at a time (#1421). */
  name?: string
  summary: ReactNode
  /** Open from the start: what it holds came back refused. */
  open?: boolean
  /** The rule above: off for the first row of a list. */
  rule?: boolean
  className?: string
  /** Each time it opens: what it holds loads then. */
  onOpen?: () => void
  children: ReactNode
}) {
  return (
    <details
      id={id}
      name={name}
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open) onOpen?.()
      }}
      className={cx(
        'scroll-mt-2xl',
        rule ? 'border-t border-rule' : undefined,
        className,
      )}
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-md font-display text-row-title select-none [&::-webkit-details-marker]:hidden">
        {summary}
        {/* Only its own fold turns it: a group variant would match an open
            fold around this one too. */}
        <Icon
          name="chevron"
          className="size-[18px] shrink-0 text-ink-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
        />
      </summary>
      <div className="flex flex-col gap-lg pt-xs pb-md">{children}</div>
    </details>
  )
}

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
        'scroll-mt-2xl',
        boxed
          ? 'rounded-card border border-rule bg-surface'
          : 'border-t border-rule',
      )}
    >
      <details open={open}>
        <summary
          className={cx(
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
            name="chevron"
            className="size-[18px] shrink-0 text-ink-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
          />
        </summary>
        <div
          className={cx(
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

// The ⋯ of a list's row (#1368): the row keeps one action in sight and the rest wait here, so a list of twenty rows
// does not repeat twenty buttons. A `<details>`, so it opens without the JavaScript; with it, a tap outside or Esc
// closes it (`closeOnOutside`). The panel opens under the ⋯, from its right edge; the rows are `MENU_ROW` links or
// buttons. `relative z-10`: it sits over a row whose title stretches over it. A screen's head uses it too (the Casa's
// Renomear and Excluir, #1461), with a wider panel that holds a form.

export function RowMenu({
  label,
  open,
  panelClassName,
  children,
}: {
  /** The ⋯'s name for a screen reader: "Mais sobre O Farol". */
  label: string
  /** Open from the start: what it holds came back refused. */
  open?: boolean
  /** The panel's width, for a menu that holds a form. */
  panelClassName?: string
  children: ReactNode
}) {
  return (
    <details
      ref={closeOnOutside}
      open={open}
      className="relative z-10 shrink-0 open:z-30"
    >
      <summary
        aria-label={label}
        className="inline-flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-fg-2 transition-colors duration-(--duration-state) hover:bg-sunken hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden"
      >
        <RowMenuIcon name="more" size={22} />
      </summary>
      <div
        className={cx(
          `absolute right-0 z-20 mt-1 flex w-max max-w-72 flex-col ${MENU_PANEL}`,
          panelClassName,
        )}
      >
        {children}
      </div>
    </details>
  )
}

// A list of places (#987): what lives under a tab, one row per screen, the name and one short line of what is there,
// the chevron at the right. The tab landings (Explorar, Amigos, Você) are these lists, so every screen is one tap
// from its landing. A row is a link the whole width, 56px or more; the rows sit on the raised tone, split by a 1px
// line, and the group's name is over them.

export interface LinkListItem {
  href: string
  label: string
  /** One short line: what the screen holds. */
  hint?: string
  /** At the row's right, before the chevron (a count, "falhando"). */
  aside?: ReactNode
}

export function LinkList({
  title,
  items,
  children,
}: {
  /** The group's name, a heading over the rows. */
  title?: string
  items: readonly LinkListItem[]
  /** Rows after the links, each its own `<li>` (a row that is a button,
   * "Instalar o app"). */
  children?: ReactNode
}) {
  return (
    <section className="font-ui text-fg">
      {title && (
        <h2 className="mb-2 px-1 text-overline text-fg-2 uppercase">{title}</h2>
      )}
      <ul
        aria-label={title}
        className="overflow-hidden rounded-md border border-line bg-raised"
      >
        {items.map((item) => (
          <li
            key={item.href}
            className="not-first:border-t not-first:border-line"
          >
            <LinkRow item={item} />
          </li>
        ))}
        {children}
      </ul>
    </section>
  )
}

/** One row of a list of places, alone: the whole-width link, for a list
 * that draws its own rows (one that grows as it scrolls, a Perfil's
 * people). The list around it draws the lines between rows. */
export function LinkRow({ item }: { item: LinkListItem }) {
  return (
    <AppLink
      href={item.href}
      className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-title-s">{item.label}</span>
        {item.hint && (
          <span className="mt-0.5 block text-caption text-fg-2">
            {item.hint}
          </span>
        )}
      </span>
      {item.aside && (
        <span className="shrink-0 text-caption text-fg-2">{item.aside}</span>
      )}
      <LinkListIcon
        name="chevronRight"
        size={20}
        className="shrink-0 text-fg-2"
      />
    </AppLink>
  )
}
