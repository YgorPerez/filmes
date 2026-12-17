import { CONTINUE_TITLE, cardLabel, homeRows } from '@filmes/finder/home'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { AppLink } from './button'
import { MENU_PANEL, MENU_ROW } from './button-class'
import { cx } from './cx'
import { FinderCard, type HomeFilm } from './finder-home'
import { Icon } from './icons'
import { ShelfItem, ShelfRow } from './shelf-row'
import { REMOVE_CONTINUE } from '#/content/continue-watching'

// Continuar assistindo on the signed-in home (#2027): the Finder's row (#1973) as a shelf of the home, with the
// Finder's title card (the poster, its progress bar, the next episode's tag) and the arrows of the other shelves. The
// row keeps what the Finder's home keeps (`homeRows`: a film between 3% and 95%, not taken out, or a series with an
// episode to watch), so the web and the app never disagree. Each card has a ⋯ in its corner, always there, with
// Remover de Continuar assistindo (#2030): the APK's removal, which takes the card out of the row in place.

/** Her titles in progress, as a carousel; nothing when there is none.
 * `href` gives each card's page; `onRemove` takes a title out of the row,
 * true once it did. */
export function ContinueRow({
  unfinished,
  href,
  onRemove,
}: {
  unfinished: readonly HomeFilm[]
  href: (film: HomeFilm) => string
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
            <div className="relative">
              <AppLink
                href={href(film)}
                aria-label={cardLabel(film) + ', continuar assistindo'}
                className="block rounded-md no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
              >
                <FinderCard film={film} priority={i < 3} />
              </AppLink>
              {remove && (
                <CardMenu title={film.title} onRemove={() => remove(film)} />
              )}
            </div>
          </ShelfItem>
        ))}
      </ShelfRow>
      {failed && (
        <p role="alert" className="text-body-m text-fg">
          {REMOVE_CONTINUE.failed}
        </p>
      )}
    </div>
  )
}

/** Calls `close` on a tap outside `box` while `open`. */
function useTapOutside(
  box: RefObject<HTMLElement | null>,
  open: boolean,
  close: () => void,
) {
  useEffect(() => {
    if (!open) return
    const doc = box.current?.ownerDocument
    const down = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) close()
    }
    doc?.addEventListener('pointerdown', down)
    return () => doc?.removeEventListener('pointerdown', down)
  }, [box, open, close])
}

/** The ⋯ of a card, on a 44px target over the poster's corner, and its one
 * choice over the poster. Escape, or a tap outside, closes it. */
function CardMenu({
  title,
  onRemove,
}: {
  title: string
  onRemove: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  useTapOutside(box, open, () => setOpen(false))
  return (
    <div
      ref={box}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        setOpen(false)
        opener.current?.focus()
      }}
    >
      <button
        ref={opener}
        type="button"
        aria-label={REMOVE_CONTINUE.options(title)}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="absolute top-0 right-0 grid size-11 cursor-pointer place-items-center rounded-round text-fg focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand-ink"
      >
        <span className="grid size-8 place-items-center rounded-round bg-canvas hover:bg-sunken">
          <Icon name="more" size={20} />
        </span>
      </button>
      {open && (
        <div
          id={id}
          className={cx('absolute inset-x-1 top-11 z-20', MENU_PANEL)}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void onRemove().finally(() => {
                setBusy(false)
                setOpen(false)
              })
            }}
            className={cx(MENU_ROW, 'w-full text-left')}
          >
            {REMOVE_CONTINUE.remove}
          </button>
        </div>
      )}
    </div>
  )
}
