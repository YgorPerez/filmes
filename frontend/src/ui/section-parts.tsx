import { Fragment, type ReactNode } from 'react'

// A section's card and the rows in it, for the screens that show a list and
// post nothing; the fields and the forms are `person-parts.tsx`'s.

/** A section of the Pessoa's page: a card with its title. */
export function Section({
  id,
  title,
  lead,
  plain = false,
  titleHidden = false,
  children,
}: {
  id: string
  title: string
  lead?: string
  /** No card: a section inside a fold or another card, apart by its
   * heading and the space around it (#272). */
  plain?: boolean
  /** The heading for the screen reader only: the fold around the
   * section already shows its name (#1421). */
  titleHidden?: boolean
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className={`flex flex-col gap-xl ${plain ? '' : 'rounded-card border border-rule bg-surface p-xl'}`}
    >
      <div className="flex flex-col gap-xs">
        <h2
          id={id}
          className={titleHidden ? 'sr-only' : 'font-display text-title-m'}
        >
          {title}
        </h2>
        {lead && <p className="text-meta text-ink-2">{lead}</p>}
      </div>
      {children}
    </section>
  )
}

/** The items of a section, one per row, or what to say when there are
 * none. */
export function Items({
  empty,
  children,
}: {
  empty: string
  children: ReactNode[]
}) {
  return children.length === 0 ? (
    <p className="text-ink-2">{empty}</p>
  ) : (
    <ul className="flex flex-col">{children}</ul>
  )
}

/** An item's row, for a list that draws its own `<li>` (#895). */
const ITEM_ROW =
  'flex scroll-mt-2xl flex-wrap items-start justify-between gap-sm border-rule py-sm not-first:border-t'

/** What goes in an item's row: the lines, then the actions. */
function ItemBody({
  children,
  actions,
}: {
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <>
      <div className="flex min-w-0 flex-1 basis-[240px] flex-col gap-0.5">
        {children}
      </div>
      {actions}
    </>
  )
}

export function Item({
  id,
  children,
  actions,
}: {
  /** For a link to the item (`#id`): an edit comes back to it (#330). */
  id?: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <li id={id} className={ITEM_ROW}>
      <ItemBody actions={actions}>{children}</ItemBody>
    </li>
  )
}

/** The line under an item: its parts joined by a middle dot. */
export function Meta({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <span className="text-meta text-ink-2">
      {parts
        .filter((part) => part !== null && part !== false && part !== '')
        .map((part, index) => (
          <Fragment key={index}>
            {index > 0 && ' · '}
            {part}
          </Fragment>
        ))}
    </span>
  )
}
