import type { ReactNode } from 'react'
import { AppLink } from './button'
import { cx } from './cx'
import { Icon } from './icons'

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
  /** Below 900px alone: a place the wide page opens from elsewhere. */
  phone?: boolean
  /** Skip double-tap zoom on this link while keeping pan and pinch zoom. */
  skipDoubleTapZoom?: boolean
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
        <h2 className="mb-2 text-overline text-fg-2 uppercase">{title}</h2>
      )}
      <ul
        aria-label={title}
        className="overflow-hidden rounded-md border border-line bg-raised"
      >
        {items.map((item) => (
          <li
            key={item.href}
            className={cx(
              'not-first:border-t not-first:border-line',
              item.phone && 'min-[900px]:hidden',
            )}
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
      className={cx(
        'flex min-h-14 items-center gap-3 px-4 py-2.5 text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
        item.skipDoubleTapZoom && 'touch-manipulation',
      )}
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
      <Icon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
    </AppLink>
  )
}
