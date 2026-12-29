import { CONTINUE_TITLE, cardLabel, homeRows } from '@filmes/finder/home'
import { useEffect, useRef, useState } from 'react'
import type { CardMarks } from '../card-marks'
import { AppLink } from './button'
import type { HomeFilm } from './finder-home'
import { FinderCard } from './finder-card'
import { CARD_ACTION } from './button-class'
import { CardMenu } from './card-menu'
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
  marks,
  onRemove,
  onRemoved,
}: {
  onRemoved?: (film: HomeFilm) => void
  unfinished: readonly HomeFilm[]
  marks?: CardMarks
  href: (film: HomeFilm) => string
  labels: ContinueRowLabels
  onRemove?: (film: HomeFilm) => Promise<boolean>
}) {
  const [removed, setRemoved] = useState<ReadonlySet<HomeFilm>>(new Set())
  const [failed, setFailed] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const focusNext = useRef(false)
  // The removed card took the focus with it: the row's first card has it.
  useEffect(() => {
    if (focusNext.current) {
      const next =
        wrap.current?.querySelector('a') ??
        document.querySelector<HTMLElement>(
          'main a, main button:not(:disabled)',
        )
      next?.focus()
    }
    focusNext.current = false
  })
  const shown = unfinished.map((film) =>
    removed.has(film) ? { ...film, dismissed: true } : film,
  )
  const [row] = homeRows<HomeFilm>({ shelves: [], unfinished: shown })
  if (!row) return null
  const remove =
    onRemove &&
    (async (film: HomeFilm) => {
      setFailed(false)
      if (await onRemove(film)) {
        // homeRows decorates each card. Keep the original progress record
        // so a later play of this title can bring it back.
        const point = unfinished.find((item) => item.id === film.id)
        if (!point) return
        focusNext.current = true
        if (onRemoved) onRemoved(point)
        else setRemoved((films) => new Set(films).add(point))
      } else setFailed(true)
    })
  return (
    <div ref={wrap} className="flex flex-col gap-2">
      <ShelfRow title={CONTINUE_TITLE}>
        {row.films.map((film, i) => (
          <ShelfItem key={film.id}>
            <ContinueCard
              film={film}
              marks={marks}
              href={href(film)}
              priority={i < 3}
              labels={labels}
              remove={remove}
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

/** One card of the row: its page, and the ⋯ beside its title. */
function ContinueCard({
  film,
  marks,
  href,
  priority,
  labels,
  remove,
}: {
  film: HomeFilm
  marks?: CardMarks
  href: string
  priority: boolean
  labels: ContinueRowLabels
  remove?: (film: HomeFilm) => Promise<void>
}) {
  const card = marks?.film(film) ?? film
  const play = film.kind === 'show' ? href : href + '#continuar'
  return (
    <CardMenu
      label={labels.options(film.title)}
      film={card}
      href={href.split('#')[0]!}
      playHref={play}
      row="continuar"
      marks={marks?.menu(film)}
      actions={(close) =>
        remove && (
          <RemoveButton
            labels={labels}
            onRemove={() => remove(film)}
            close={close}
          />
        )
      }
    >
      <AppLink
        href={play}
        aria-label={cardLabel(card) + ', continuar assistindo'}
        className="group block rounded-md no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
      >
        <FinderCard menu film={card} priority={priority} />
      </AppLink>
    </CardMenu>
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
        void onRemove().finally(() => {
          setBusy(false)
          close()
        })
      }}
      className={CARD_ACTION}
    >
      {labels.remove}
    </button>
  )
}
