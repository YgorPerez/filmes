import { CONTINUE_TITLE, cardLabel, homeRows } from '@filmes/finder/home'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppLink } from './button'
import { MENU_ROW } from './button-class'
import { cx } from './cx'
import type { HomeFilm } from './finder-home'
import { FinderCard, CardMenu } from './finder-card'
import { ShelfItem, ShelfRow } from './shelf-row'

// Continuar assistindo on the signed-in home (#2027): the Finder's row (#1973) as a shelf of the home, with the
// Finder's title card (the poster, its progress bar, the next episode's tag) and the arrows of the other shelves. The
// row keeps what the Finder's home keeps (`homeRows`: a film between 3% and 95%, not taken out, or a series with an
// episode to watch), so the web and the app never disagree. Each card has a ⋯ in its corner, always there, with
// Remover de Continuar assistindo (#2030): the APK's removal, which takes the card out of the row in place.

/** The row's words: the ⋯'s choice, the line when it failed, and the ⋯'s name for a title. */
export interface ContinueRowLabels {
  readonly remove: string
  readonly failed: string
  readonly options: (title: string) => string
}

/** Her titles in progress, as a carousel; nothing when there is none.
 * `href` gives each card's page; `onRemove` takes a title out of the row,
 * true once it did. */
export function ContinueRow({
  unfinished,
  href,
  labels,
  onRemove,
}: {
  unfinished: readonly HomeFilm[]
  href: (film: HomeFilm) => string
  labels: ContinueRowLabels
  onRemove?: (film: HomeFilm) => Promise<boolean>
}) {
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  const [failed, setFailed] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  // The removed card took the focus with it: the row's first card has it.
  useEffect(() => {
    if (removed.size) wrap.current?.querySelector('a')?.focus()
  }, [removed])
  const shown = unfinished.map((film) =>
    removed.has(film.id) ? { ...film, dismissed: true } : film,
  )
  const [row] = homeRows<HomeFilm>({ shelves: [], unfinished: shown })
  if (!row) return null
  const remove =
    onRemove &&
    (async (film: HomeFilm) => {
      setFailed(false)
      if (await onRemove(film)) setRemoved((ids) => new Set(ids).add(film.id))
      else setFailed(true)
    })
  return (
    <div ref={wrap} className="flex flex-col gap-2">
      <ShelfRow title={CONTINUE_TITLE}>
        {row.films.map((film, i) => (
          <ShelfItem key={film.id}>
            <ContinueCard
              film={film}
              href={
                film.kind === 'show' ? href(film) : href(film) + '#continuar'
              }
              priority={i < 3}
              menu={
                <CardMenu
                  label={labels.options(film.title)}
                  film={film}
                  href={href(film).split('#')[0]!}
                  row="continuar"
                >
                  {(close) =>
                    remove && (
                      <RemoveButton
                        labels={labels}
                        onRemove={() => remove(film)}
                        close={close}
                      />
                    )
                  }
                </CardMenu>
              }
            />
          </ShelfItem>
        ))}
      </ShelfRow>
      {failed && (
        <p role="alert" className="text-body-m text-fg">
          {labels.failed}
        </p>
      )}
    </div>
  )
}

/** One card of the row: its page, and the ⋯ over its corner. */
function ContinueCard({
  film,
  href,
  priority,
  menu,
}: {
  film: HomeFilm
  href: string
  priority: boolean
  menu: ReactNode
}) {
  return (
    <div className="relative">
      <AppLink
        href={href}
        aria-label={cardLabel(film) + ', continuar assistindo'}
        className="block rounded-md no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
      >
        <FinderCard film={film} priority={priority} />
      </AppLink>
      {menu}
    </div>
  )
}

function RemoveButton({
  labels,
  onRemove,
  close,
}: {
  labels: ContinueRowLabels
  onRemove: () => Promise<void>
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void onRemove().finally(close)
      }}
      className={cx(MENU_ROW, 'min-h-12 w-full text-left')}
    >
      {labels.remove}
    </button>
  )
}
