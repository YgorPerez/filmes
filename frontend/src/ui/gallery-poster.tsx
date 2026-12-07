import type { SeenSaid } from '#/content/gallery-seen'
import type { GalleryFilm } from '#/platform/gallery'
import { GALLERY } from './gallery.copy'
import { NominateRows, type NominateMenu } from './gallery-nominate-rows'
import { buttonVariants } from './kit/button-variants'
import { closeOnOutside } from './kit/dismiss'
import { Icon } from './kit/icon'
import { MENU_ROW } from './kit/menu-row'
import { Sticker } from './kit/sticker'
import { PosterCover, TapeCase } from './kit/tape-case'
import { RatingStrip } from './rating-strip'
import { useFilmLinkClick } from './film-view-sheet'

// A poster of the Galeria (#556, #562): the tape that opens the film's page
// (`/filme/<id>`), the JÁ VI stamp with her Nota, and under it the one-tap
// "Já vi", which opens the 1–10 strip (`SeenSheet`, at the foot of the
// screen), "Desfazer" for what she has just said, and the "…" menu, where
// "Quero ver" (#566; "Na minha lista" on the poster) and the Indicação
// (#567, `NominateRows`) join "Abrir a página do filme". The strip needs
// the script, as the rating mode's does (#569): without it, no "Já vi";
// the menu is a `<details>` and works, opening under the "…" (`sideOf`).
// "Já vi", "Desfazer" and "…" are
// each a 44×44px target at least (#931), the text at the edge of it.
// With the JavaScript, a tap on the poster opens the film's sheet over the
// grid (#990, `FilmSheetHost`); without it, the page.

/** A poster's width on the Galeria's grid (3 columns, 4 from 560px, 5
 * from 1040px), for its `srcset`; the rating mode's grid is the same. */
export const GALLERY_SIZES =
  '(min-width: 1040px) 160px, (min-width: 560px) 22vw, 31vw'

/** The address of a film's page. */
const filmPath = (id: string) => `/filme/${encodeURIComponent(id)}`

type Mark = number | 'seen' | null

/** The menu's "Quero ver" (#566): a toggle for her Lista do filmes, or,
 * for a film only an imported list has, the service to remove it at. */
function WantToWatch({
  list,
  onList,
}: {
  list: string | null
  onList?: () => void
}) {
  if (list !== null && list !== 'filmes')
    return (
      <p className="flex flex-col px-md py-xs">
        <span className="font-display text-control">
          {GALLERY.onImported(list)}
        </span>
        <span className="text-meta text-ink-2">{GALLERY.removeAt(list)}</span>
      </p>
    )
  if (!onList) return null
  const on = list === 'filmes'
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onList}
      className={MENU_ROW}
    >
      {GALLERY.wantToWatch}
      {on && <Icon name="check" />}
    </button>
  )
}

/** Where the menu opens, under the "…" (#970). Below 560px, across the
 * whole grid (the `<ul>` is its containing block, the poster is not
 * positioned there), so no poster's menu runs past the screen at 360px
 * and its long rows wrap. From 560px, on the poster: from its left edge
 * on the left half of the row (4 columns, 5 from 1040px, as `Grid` lays
 * them), from its right edge on the right half. */
function sideOf(n: number) {
  const left = (columns: number) =>
    ((n - 1) % columns) + 1 <= Math.ceil(columns / 2)
  return [
    'max-[559px]:inset-x-0',
    left(4)
      ? 'min-[560px]:max-[1039px]:left-0'
      : 'min-[560px]:max-[1039px]:right-0',
    left(5) ? 'min-[1040px]:left-0' : 'min-[1040px]:right-0',
  ].join(' ')
}

/** The "…" menu. */
function Actions({
  film,
  n,
  list,
  onList,
  nominate,
}: {
  film: GalleryFilm
  n: number
  list: string | null
  onList?: () => void
  nominate?: NominateMenu
}) {
  return (
    <details ref={closeOnOutside}>
      <summary
        className={buttonVariants({
          variant: 'link',
          className:
            'min-w-touch cursor-pointer list-none justify-end [&::-webkit-details-marker]:hidden',
        })}
      >
        <span aria-hidden="true">…</span>
        <span className="sr-only">{GALLERY.actions}</span>
      </summary>
      <div
        className={`absolute z-20 mt-xs rounded-card border border-rule bg-surface p-xs min-[560px]:w-max min-[560px]:max-w-80 ${sideOf(n)}`}
      >
        <WantToWatch list={list} onList={onList} />
        {nominate && (
          <NominateRows
            film={film}
            sessions={nominate.sessions}
            onNominate={nominate.onNominate}
          />
        )}
        <a href={filmPath(film.id)} className={MENU_ROW}>
          {GALLERY.openFilm}
        </a>
      </div>
    </details>
  )
}

type RowProps = {
  film: GalleryFilm
  n: number
  mark: Mark
  open: boolean
  list: string | null
  onSeen?: () => void
  onUndo?: () => void
  onList?: () => void
  nominate?: NominateMenu
}

/** "Já vi", "Desfazer" and the "…" menu, under the tape. */
function Row({
  film,
  n,
  mark,
  open,
  list,
  onSeen,
  onUndo,
  onList,
  nominate,
}: RowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-sm">
      {onSeen && (
        <button
          type="button"
          aria-expanded={open}
          aria-label={GALLERY.seenButton(film.title, mark)}
          onClick={onSeen}
          className={buttonVariants({
            variant: 'link',
            className: 'min-w-touch',
          })}
        >
          {GALLERY.seenShort}
        </button>
      )}
      {onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className={buttonVariants({
            variant: 'link',
            className: 'min-w-touch',
          })}
        >
          {GALLERY.undo}
        </button>
      )}
      <span className="ml-auto">
        <Actions
          film={film}
          n={n}
          list={list}
          onList={onList}
          nominate={nominate}
        />
      </span>
    </div>
  )
}

export function GalleryPoster({
  film,
  n,
  anchor,
  mark,
  open = false,
  list,
  onSeen,
  onUndo,
  onList,
  nominate,
}: {
  film: GalleryFilm
  /** Its place in the grid, from 1. */
  n: number
  /** Its id, where the focus goes after "Mais filmes". */
  anchor?: string
  /** The stamp: her Nota, `seen` without one, or null. */
  mark: Mark
  /** Its strip is open. */
  open?: boolean
  /** Opens its strip; none before the script. */
  onSeen?: () => void
  /** Takes back what she has just said of it. */
  onUndo?: () => void
  /** The list it is on now (#566): `filmes`, a service, or null. */
  list: string | null
  /** Puts it on her Lista do filmes or takes it off; none before the
   * script. */
  onList?: () => void
  /** The Indicação's rows (#567); none, no rows. */
  nominate?: NominateMenu
}) {
  const onOpen = useFilmLinkClick(film.id)
  return (
    <div
      id={anchor}
      className="flex min-w-0 flex-col gap-2xs min-[560px]:relative"
    >
      <a
        href={filmPath(film.id)}
        onClick={onOpen}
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
                sizes={GALLERY_SIZES}
                load={n === 1 ? 'priority' : n > 12 ? 'lazy' : 'eager'}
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
        {list !== null && (
          <span className="text-meta-strong text-ink-2">
            {GALLERY.onMyList}
          </span>
        )}
      </a>
      <Row
        film={film}
        n={n}
        mark={mark}
        open={open}
        list={list}
        onSeen={onSeen}
        onUndo={onUndo}
        onList={onList}
        nominate={nominate}
      />
    </div>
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
    <div
      data-action-bar=""
      className="sticky bottom-0 z-10 flex flex-col gap-md rounded-t-panel border-x border-t border-rule bg-surface px-lg pt-sm pb-bar-safe"
    >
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
