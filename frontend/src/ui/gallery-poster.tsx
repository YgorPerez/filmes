import { AppLink } from '#/ui/app-link'
import type { SeenSaid } from '#/content/gallery-seen'
import type { GalleryFilm } from '#/platform/gallery'
import { GALLERY } from './gallery.copy'
import { NominateRows, type NominateMenu } from './gallery-nominate-rows'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { MENU_PANEL, MENU_ROW } from './ds/menu-row'
import { Poster } from './ds/poster'
import { PredictedFact } from './ds/poster-card'
import { closeOnOutside } from './kit/dismiss'
import { RatingStrip } from './rating-strip'
import { useHydrated } from './kit/mutation-submit'
import { useRef, useState } from 'react'
import { useFilmLinkClick } from './film-view-sheet'

// A poster of the Galeria (#556, #562, redrawn in #992): the poster card of
// the design system that opens the film's page (`/filme/<id>`), the "Já vi"
// seal with her Nota, and under it the one-tap "Já vi", which opens the
// 1–10 strip (`SeenSheet`, at the foot of the screen), "Desfazer" for what
// she has just said, "Quero ver" (#566; a bookmark beside "Já vi" and a
// seal on the poster since #1043), and the "…" menu, where the Indicação
// (#567, `NominateRows`) joins "Abrir a página do filme". The strip needs the script, as the rating
// mode's does (#569): without it, no "Já vi"; the menu is a `<details>` and
// works, opening under the "…" (`sideOf`). "Já vi", "Desfazer" and "…" are
// each a 44px tall target (#931). With the JavaScript, a tap on
// the poster opens the film's sheet over the grid (#990, `FilmSheetHost`);
// without it, the page. Since #1368 every card has the same three slots,
// icons whatever its state, so a row of the grid lines its actions up on
// one line, 38px wide each to fit a phone's third: Já vi (the eye in every
// view since #1651; her Nota is the seal's), which "Desfazer" takes the
// place of while there is something to take back; the bookmark, filled
// while the film is on a list and the only mark of it (#1651: no seal on
// the poster repeats it; a film only an imported list has keeps its
// filled bookmark, which does nothing); and the "…". Under the Nota
// prevista order, a line under the facts says it and how sure it is,
// "previsto 8,5 · 80%" (#1702).

/** A poster's width on the Galeria's grid (3 columns, 4 from 560px, 5
 * from 1040px), for its `srcset`; the rating mode's grid is the same. */
export const GALLERY_SIZES =
  '(min-width: 1040px) 160px, (min-width: 560px) 22vw, 31vw'

/** The address of a film's page. */
const filmPath = (id: string) => `/filme/${encodeURIComponent(id)}`

type Mark = number | 'seen' | null

/** Her own mark over the poster's foot: neutral, not the app's light
 * (amber) nor a choice to act on (red). At the foot, never the top, where
 * a poster without art sets its title (#1297). A phone tile holds only
 * "✓ 6" on one line (#1426): the check and her Nota; the whole "Já vi ·
 * 6 de 10" is for a screen reader, and the sheet says it in full. */
export function SeenSeal({
  mark,
  children,
}: {
  mark: number | 'seen'
  children: string
}) {
  return (
    <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-xs border border-line bg-raised px-1.5 py-0.5 font-ui text-overline whitespace-nowrap text-fg tabular-nums">
      <Icon name="check" size={12} />
      {mark !== 'seen' && (
        <span aria-hidden="true">{String(mark).replace('.', ',')}</span>
      )}
      <span className="sr-only">{children}</span>
    </span>
  )
}

/** A film only an imported list has (#566): the menu says the service to
 * remove it at. */
function ImportedList({ list }: { list: string | null }) {
  if (list === null || list === 'filmes') return null
  return (
    <p className="flex flex-col px-3 py-2">
      <span className="text-control-m text-fg">{GALLERY.onImported(list)}</span>
      <span className="text-caption text-fg-2">{GALLERY.removeAt(list)}</span>
    </p>
  )
}

/** One icon slot of a card's row (#1368): 44px tall, 38px wide, so three
 * fit a phone's column of the grid on one line. */
const SLOT =
  'inline-flex h-11 w-9.5 cursor-pointer items-center justify-center rounded-full transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand-ink'

/** "Quero ver" (#566), out of the "…" menu since #1043: the bookmark
 * beside "Já vi", a toggle for her Lista do filmes, filled while on it.
 * A film only an imported list has gets none: the menu says where to
 * take it off. */
function WantToWatch({
  list,
  rated,
  onList,
}: {
  list: string | null
  /** She gave it a Nota: no "Quero ver" to put it on her list (#1558);
   * one already there still comes off. */
  rated: boolean
  onList?: () => void
}) {
  const on = list === 'filmes'
  if ((list !== null && !on) || (on && !onList))
    // An imported list's film, or hers before the script: the slot stays,
    // the bookmark filled, the only mark of the list on the card (#1651),
    // and the "…" says where to take an imported one off.
    return (
      <span className={cx(SLOT, 'cursor-default text-fg-2')}>
        <Icon name="bookmark" size={20} filled />
        <span className="sr-only">{GALLERY.onMyList}</span>
      </span>
    )
  if (!onList) return null
  if (rated && !on) return null
  return (
    <>
      <button
        type="button"
        aria-pressed={on}
        aria-label={GALLERY.wantToWatch}
        onClick={onList}
        className={cx(SLOT, 'text-brand-ink')}
      >
        <Icon name="bookmark" size={20} filled={on} />
      </button>
      {on && <span className="sr-only">{GALLERY.onMyList}</span>}
    </>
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

type ActionsProps = {
  film: GalleryFilm
  n: number
  list: string | null
  nominate?: NominateMenu
}

/** The "…" menu. It closes once a row acted (#1043); while closed, its
 * rows are not there at all, so nothing nameless sits in the card. */
function Actions({ film, n, list, nominate }: ActionsProps) {
  const details = useRef<HTMLDetailsElement | null>(null)
  const [open, setOpen] = useState(false)
  const live = useHydrated()
  const close = () => {
    if (details.current) details.current.open = false
  }
  const onNominate = nominate?.onNominate
  return (
    <details
      ref={(element) => {
        details.current = element
        return closeOnOutside(element)
      }}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className={cx(
          SLOT,
          'list-none text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden',
        )}
      >
        <Icon name="more" size={22} />
        <span className="sr-only">{GALLERY.actions}</span>
      </summary>
      {(open || !live) && (
        <div
          className={cx(
            'absolute z-20 mt-1 min-[560px]:w-max min-[560px]:max-w-80',
            MENU_PANEL,
            sideOf(n),
          )}
        >
          <ImportedList list={list} />
          {nominate && (
            <NominateRows
              film={film}
              sessions={nominate.sessions}
              onNominate={
                onNominate &&
                ((session) => {
                  close()
                  onNominate(session)
                })
              }
            />
          )}
          <AppLink href={filmPath(film.id)} className={MENU_ROW}>
            {GALLERY.openFilm}
          </AppLink>
        </div>
      )}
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

/** Já vi, or Desfazer while there is something to take back, the
 * bookmark and the "…" menu, under the card. */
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
    // At the card's foot: a one-line title and a two-line one leave the
    // row's actions on one line across the grid (#1297).
    <div className="-mx-1 mt-auto flex items-center pt-1">
      {onUndo ? (
        <button
          type="button"
          onClick={onUndo}
          aria-label={GALLERY.undo}
          className={cx(SLOT, 'text-fg')}
        >
          <Icon name="undo" size={20} />
        </button>
      ) : (
        onSeen && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={GALLERY.seenButton(film.title, mark)}
            onClick={onSeen}
            className={cx(SLOT, mark === null ? 'text-fg-2' : 'text-fg')}
          >
            <Icon name="eye" size={20} />
          </button>
        )
      )}
      <span className="ml-auto flex items-center">
        <WantToWatch
          list={list}
          rated={typeof mark === 'number'}
          onList={onList}
        />
        <Actions film={film} n={n} list={list} nominate={nominate} />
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
  /** The seal: her Nota, `seen` without one, or null. */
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
  // Under the Nota prevista order, her previsto takes the IMDb's place
  // (#1703).
  const facts = [
    film.year === null ? null : String(film.year),
    film.rating === null || film.predicted !== undefined
      ? null
      : GALLERY.imdb(film.rating),
  ].filter((fact) => fact !== null)
  const onOpen = useFilmLinkClick(film.id)
  return (
    <div
      id={anchor}
      className="flex h-full min-w-0 flex-col font-ui text-fg min-[560px]:relative"
    >
      <AppLink
        href={filmPath(film.id)}
        onClick={onOpen}
        aria-label={GALLERY.poster(film.title, film.year)}
        className="group block rounded-md text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
      >
        <div className="relative">
          <Poster
            src={film.poster}
            title={film.title}
            sizes={GALLERY_SIZES}
            priority={n === 1}
            className={cx(
              'transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]',
              open && 'outline-2 outline-offset-2 outline-brand-ink',
            )}
          />
          {mark !== null && (
            <SeenSeal mark={mark}>{GALLERY.stamp(mark)}</SeenSeal>
          )}
        </div>
        <span className="mt-2 line-clamp-2 text-title-s font-stretch-semi-condensed">
          {film.title}
        </span>
        {facts.length > 0 && (
          <span className="mt-0.5 block text-caption text-fg-2 tabular-nums">
            {facts.join(' · ')}
          </span>
        )}
        {film.predicted && (
          <span className="mt-0.5 block text-caption tabular-nums">
            <PredictedFact
              value={film.predicted.value}
              confidence={film.predicted.confidence}
            />
          </span>
        )}
      </AppLink>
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

/** The foot of the screen where an open strip or a refusal sits: the
 * raised tone, the sheet's rounded top, over the safe area. */
export const FOOT =
  'sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 rounded-t-lg border-x border-t border-line bg-raised px-4 pt-3 pb-bar-safe font-ui text-fg min-[900px]:mx-0'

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
    <div data-action-bar="" className={FOOT}>
      {refused !== null && (
        <p role="status" className="text-body-m font-semibold">
          {refused}
        </p>
      )}
      {film !== null && (
        <RatingStrip
          key={film.id}
          title={film.title}
          value={mark ?? undefined}
          onRate={onSay}
          onClose={onClose}
        />
      )}
    </div>
  )
}
