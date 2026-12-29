import {
  CONTINUE_ALL,
  CONTINUE_TITLE,
  cardLabel,
  homeRows,
} from '@filmes/finder/home'
import { useEffect, useRef, useState } from 'react'
import type { CardMarks } from '../card-marks'
import { AppLink } from './button'
import type { HomeFilm } from './finder-home'
import { FinderCard } from './finder-card'
import { CARD_ACTION } from './button-class'
import { CardMenu } from './card-menu'
import { ShelfRow } from './shelf-row'
import { CarouselItem } from '../shadcn/carousel'
import { toWatchHref } from '#/content/to-watch-link'

// homeRows selects the same ten visible titles as the phone and TV. Keep
// the overflow here so removal can fill the last place without another read.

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
        wrap.current?.querySelector<HTMLAnchorElement>('a[aria-label]') ??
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
        focusNext.current = true
        if (onRemoved) onRemoved(film)
        else setRemoved((films) => new Set(films).add(film))
      } else setFailed(true)
    })
  return (
    <div ref={wrap} className="flex flex-col gap-2">
      <ShelfRow
        title={CONTINUE_TITLE}
        aside={
          <AppLink
            href={toWatchHref({ situacao: 'comecados' })}
            className="inline-flex min-h-11 items-center whitespace-nowrap px-2 text-control-s text-fg-2 underline underline-offset-4 hover:text-fg"
          >
            {CONTINUE_ALL}
          </AppLink>
        }
      >
        {row.films.map((film, i) => (
          <CarouselItem className="w-[min(74vw,18rem)]" key={film.id}>
            <ContinueCard
              film={film}
              marks={marks}
              href={href(film)}
              priority={i < 3}
              labels={labels}
              remove={remove}
            />
          </CarouselItem>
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
        <FinderCard wide menu film={card} priority={priority} />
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
