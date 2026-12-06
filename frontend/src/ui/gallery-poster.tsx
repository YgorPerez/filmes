import type { SeenSaid } from '#/content/gallery-seen'
import type { GalleryFilm } from '#/platform/gallery'
import { GALLERY } from './gallery.copy'
import { buttonVariants } from './kit/button-variants'
import { closeOnOutside } from './kit/dismiss'
import { MENU_ROW } from './kit/menu-row'
import { Sticker } from './kit/sticker'
import { PosterCover, TapeCase } from './kit/tape-case'
import { RatingStrip } from './rating-strip'

// A poster of the Galeria (#556, #562): the tape that opens the film's page
// (`/filme/<id>`), the JÁ VI stamp with her Nota, and under it the one-tap
// "Já vi", which opens the 1–10 strip (`SeenSheet`, at the foot of the
// screen), "Desfazer" for what she has just said, and the "…" menu, where
// the watchlist toggle (#566) and the Indicação (#567) join "Abrir a
// página do filme". The strip needs the script, as the rating mode's does
// (#569): without it, no "Já vi"; the menu is a `<details>` and works.

/** The address of a film's page. */
export const filmPath = (id: string) => `/filme/${encodeURIComponent(id)}`

/** The anchor of the `n`th poster, from 1: "Mais filmes" lands there. */
export const posterAnchor = (n: number) => `filme-${n}`

type Mark = number | 'seen' | null

/** The "…" menu. */
function Actions({ film }: { film: GalleryFilm }) {
  return (
    <details ref={closeOnOutside} className="relative">
      <summary
        className={buttonVariants({
          variant: 'link',
          className:
            'cursor-pointer list-none [&::-webkit-details-marker]:hidden',
        })}
      >
        <span aria-hidden="true">…</span>
        <span className="sr-only">{GALLERY.actions}</span>
      </summary>
      <div className="absolute right-0 bottom-full z-20 mb-xs w-max rounded-card border border-rule bg-surface p-xs">
        <a href={filmPath(film.id)} className={MENU_ROW}>
          {GALLERY.openFilm}
        </a>
      </div>
    </details>
  )
}

/** "Já vi", "Desfazer" and the "…" menu, under the tape. */
function Row({
  film,
  mark,
  open,
  onSeen,
  onUndo,
}: {
  film: GalleryFilm
  mark: Mark
  open: boolean
  onSeen?: () => void
  onUndo?: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-sm">
      {onSeen && (
        <button
          type="button"
          aria-expanded={open}
          aria-label={GALLERY.seenButton(film.title, mark)}
          onClick={onSeen}
          className={buttonVariants({ variant: 'link' })}
        >
          {GALLERY.seenShort}
        </button>
      )}
      {onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className={buttonVariants({ variant: 'link' })}
        >
          {GALLERY.undo}
        </button>
      )}
      <span className="ml-auto">
        <Actions film={film} />
      </span>
    </div>
  )
}

export function GalleryPoster({
  film,
  n,
  mark,
  open = false,
  onSeen,
  onUndo,
}: {
  film: GalleryFilm
  /** Its place in the grid, from 1. */
  n: number
  /** The stamp: her Nota, `seen` without one, or null. */
  mark: Mark
  /** Its strip is open. */
  open?: boolean
  /** Opens its strip; none before the script. */
  onSeen?: () => void
  /** Takes back what she has just said of it. */
  onUndo?: () => void
}) {
  return (
    <li id={posterAnchor(n)} className="flex min-w-0 flex-col gap-2xs">
      <a
        href={filmPath(film.id)}
        aria-label={GALLERY.poster(film.title, film.year)}
        className="group flex flex-col gap-xs rounded-case no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <TapeCase
          className={`w-full transition-transform group-hover:-translate-y-0.5 ${open ? 'outline-2 outline-offset-2 outline-ink' : ''}`}
          cover={
            <>
              <PosterCover
                src={film.poster}
                title={film.title}
                alt=""
                lazy={n > 12}
              />
              {mark !== null && (
                <Sticker kind="seen" className="absolute right-xs bottom-xs">
                  {GALLERY.stamp(mark)}
                </Sticker>
              )}
            </>
          }
        />
        <span className="line-clamp-2 font-display text-meta-strong text-ink">
          {film.title}
        </span>
        <span className="text-meta text-ink-2 tabular-nums">
          {film.year !== null && <span>{film.year}</span>}
          {film.year !== null && film.rating !== null && ' · '}
          {film.rating !== null && <span>{GALLERY.imdb(film.rating)}</span>}
        </span>
      </a>
      <Row
        film={film}
        mark={mark}
        open={open}
        onSeen={onSeen}
        onUndo={onUndo}
      />
    </li>
  )
}

/** The open poster's 1–10 strip at the foot of the screen, and why the
 * last post wrote nothing. */
export function SeenSheet({
  film,
  mark,
  refused,
  onSay,
  onClose,
}: {
  film: GalleryFilm | null
  mark: Mark
  refused: string | null
  onSay: (said: SeenSaid) => void
  onClose: () => void
}) {
  if (film === null && refused === null) return null
  return (
    <div className="sticky bottom-[calc(68px+env(safe-area-inset-bottom))] z-10 flex flex-col gap-md rounded-t-panel border-x border-t border-rule bg-surface px-lg py-sm min-[900px]:bottom-0">
      {refused !== null && (
        <p role="status" className="font-display text-meta-strong">
          {refused}
        </p>
      )}
      {film !== null && (
        <RatingStrip
          key={film.id}
          title={film.title}
          value={mark ?? undefined}
          onRate={onSay}
          onSeen={() => onSay('seen')}
          onRewatch={() => onSay('rewatch')}
          onClose={onClose}
        />
      )}
    </div>
  )
}
