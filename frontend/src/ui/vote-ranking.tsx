import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import type { BillboardPerson } from '@filmes/engine'
import type { VoteDeck } from '#/platform/session-votes'
import { buttonVariants } from './session-actions'
import { KitIcon as Icon } from './kit/icon'
import { FilmSheet } from './film-sheet'
import { NeverAgainButton } from './never-again'
import { FilmCover } from './session-marks'
import type { Undone } from './vote-order'
import { VOTES } from './session-votes.copy'
import { FilmTitle } from './kit/film-title'
import { BusyLabel } from './kit/busy-label'
import { useHydrated } from './kit/fetch-form'

// The Ordem (#379): after the deck, with two or more yes films, she puts her
// sim films in the order she wants them, the one she wants most first. A
// list with the tape and a handle on each row: the handle drags the row
// (pointer) or moves it with ↑ ↓ (keyboard), the arrows beside it move it
// one step with a tap (#1298), and a tap on the film opens
// its full sheet, where a Não is the swipe's não, and Nunca mais is hers
// (#400). Enviar votos sends the
// order as it is, so the step can be skipped.

type Film = VoteDeck['films'][number]

/** The row under `y` among `rows`, leaving out the one dragged. */
const rowAt = (
  rows: readonly (HTMLElement | null)[],
  dragged: number,
  y: number,
) =>
  rows.filter((row, i) => {
    if (i === dragged || !row) return false
    const box = row.getBoundingClientRect()
    return box.top + box.height / 2 < y
  }).length

/** The handles drag the rows by the pointer. */
function useDragRows(move: (from: number, to: number) => void) {
  const rows = useRef<(HTMLLIElement | null)[]>([])
  const [dragging, setDragging] = useState<number | null>(null)
  const handle = (i: number) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.currentTarget.setPointerCapture?.(event.pointerId)
      setDragging(i)
    },
    onPointerMove: (event: PointerEvent) => {
      if (dragging === null) return
      const to = rowAt(rows.current, dragging, event.clientY)
      if (to === dragging) return
      move(dragging, to)
      setDragging(to)
    },
    onPointerUp: () => setDragging(null),
    onPointerCancel: () => setDragging(null),
  })
  return { rows, dragging, handle }
}

type VoteRankingProps = {
  /** Her sim films, in her Ordem. */
  films: readonly Film[]
  people: readonly BillboardPerson[]
  sending: boolean
  move: (from: number, to: number) => void
  /** A Não, or her Nunca mais (#400), from the film's sheet. */
  drop: (id: string, to?: Undone) => void
  back: () => void
}

export function VoteRanking({
  films,
  people,
  sending,
  move,
  drop,
  back,
}: VoteRankingProps) {
  const [open, setOpen] = useState<string | null>(null)
  const { rows, dragging, handle } = useDragRows(move)
  const sheet = films.find((f) => f.id === open)
  const onKey = (i: number) => (event: KeyboardEvent) => {
    const to =
      event.key === 'ArrowUp' ? i - 1 : event.key === 'ArrowDown' ? i + 1 : i
    if (to === i || to < 0 || to >= films.length) return
    event.preventDefault()
    move(i, to)
  }
  return (
    <>
      <RankHeading />
      <ol aria-label={VOTES.rankList} className="flex flex-col">
        {films.map((film, i) => (
          <li
            key={film.id}
            ref={(row) => {
              rows.current[i] = row
            }}
            className={`flex items-center gap-xs border-b border-line py-sm last:border-b-0 ${dragging === i ? 'bg-raised' : ''}`}
          >
            <RankFilm film={film} place={i + 1} onOpen={setOpen} />
            <StepButtons
              title={film.title}
              disabled={sending}
              up={i > 0 ? () => move(i, i - 1) : undefined}
              down={i < films.length - 1 ? () => move(i, i + 1) : undefined}
            />
            <button
              type="button"
              aria-label={VOTES.rankMove(film.title, i + 1, films.length)}
              disabled={sending}
              onKeyDown={onKey(i)}
              {...handle(i)}
              className="grid size-touch cursor-grab touch-none place-items-center text-fg-2 hover:text-fg"
            >
              <Icon name="grip" className="size-6" />
            </button>
          </li>
        ))}
      </ol>
      <RankFoot sending={sending} back={back} />
      {sheet && (
        <FilmSheet
          film={{
            id: sheet.id,
            title: sheet.title,
            originalTitle: sheet.card?.originalTitle ?? null,
            poster: sheet.card?.poster ?? null,
            details: sheet.card?.details ?? null,
          }}
          sheet={sheet.sheet}
          people={people}
          onClose={() => setOpen(null)}
        >
          <RankSheetActions
            drop={(to) => {
              setOpen(null)
              drop(sheet.id, to)
            }}
          />
        </FilmSheet>
      )}
    </>
  )
}

/** One step up or down, beside the handle (#1298): a tap moves the film
 * without a drag, which the handle alone did not tell. */
function StepButtons({
  title,
  disabled,
  up,
  down,
}: {
  title: string
  disabled: boolean
  /** None on the first row. */
  up: (() => void) | undefined
  /** None on the last row. */
  down: (() => void) | undefined
}) {
  const live = useHydrated()
  const step = (label: string, turn: string, onClick?: () => void) => (
    <button
      type="button"
      aria-label={label}
      disabled={disabled || !live || !onClick}
      onClick={onClick}
      className="grid size-touch shrink-0 cursor-pointer place-items-center rounded-full text-fg hover:bg-sunken disabled:cursor-default disabled:text-line-strong disabled:hover:bg-transparent"
    >
      <Icon name="arrow" className={`size-5 ${turn}`} />
    </button>
  )
  return (
    <div className="flex shrink-0">
      {step(VOTES.rankUp(title), '-rotate-90', up)}
      {step(VOTES.rankDown(title), 'rotate-90', down)}
    </div>
  )
}

/** How to move a row, under the page's one title, "Sua ordem" (#1457:
 * a second heading here said the same twice). It takes the focus when
 * the step opens, so a screen reader starts from it. */
function RankHeading() {
  const hint = useRef<HTMLParagraphElement>(null)
  const live = useHydrated()
  useEffect(() => hint.current?.focus(), [])
  return (
    // Nothing drags before the JavaScript: no drag to promise (#1238).
    <p
      ref={hint}
      tabIndex={-1}
      className="max-w-[60ch] text-pretty text-fg-2 outline-none"
    >
      {live ? (
        <>
          <span className="keyboard:hidden">{VOTES.rankHint.touch}</span>
          <span className="hidden keyboard:inline">{VOTES.rankHint.keys}</span>
        </>
      ) : (
        VOTES.rankHint.plain
      )}
    </p>
  )
}

/** A row's film, numbered: a tap opens its sheet. */
function RankFilm({
  film,
  place,
  onOpen,
}: {
  film: Film
  place: number
  onOpen: (id: string) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(film.id)}
      className="grid min-w-[9rem] flex-1 cursor-pointer grid-cols-[48px_1fr] items-center gap-sm text-left"
    >
      <FilmCover
        poster={film.card?.poster ?? null}
        title={film.title}
        sizes="48px"
        className="w-full"
      />
      <FilmTitle
        title={gluedTail(film.title)}
        before={
          <>
            <span className="text-fg-2 tabular-nums">{`${place}.`}</span>{' '}
          </>
        }
        // Pretty, not balanced: balance split "Green Book" in two beside
        // the arrows (#1457).
        titleClassName="text-title-s text-pretty"
      />
    </button>
  )
}

/** The title with its last short word held to the one before it: even
 * balanced, a narrow row left "de" or "2" alone on line two (#1355). */
const gluedTail = (title: string) => title.replace(/ (\S{1,3})$/u, '\u00a0$1')

/** Enviar votos, and back to the votes. */
function RankFoot({ sending, back }: { sending: boolean; back: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-lg">
      <button type="submit" className={buttonVariants()} disabled={sending}>
        <BusyLabel busy={sending} label={VOTES.send} pending={VOTES.sending} />
      </button>
      <button
        type="button"
        onClick={back}
        disabled={sending}
        className={buttonVariants({ variant: 'link' })}
      >
        {VOTES.rankBack}
      </button>
    </div>
  )
}

/** The foot of a film's sheet in the Ordem: a Não, which is the swipe's
 * não, and her Nunca mais (#400). */
function RankSheetActions({ drop }: { drop: (to: Undone) => void }) {
  return (
    <div className="sticky bottom-0 flex flex-col gap-xs rounded-md bg-raised py-md">
      <button
        type="button"
        onClick={() => drop('no')}
        className={buttonVariants({
          variant: 'option',
          className: 'self-center',
        })}
      >
        <Icon name="close" className="size-[18px]" />
        {VOTES.rankNo}
      </button>
      <p className="text-center text-caption text-fg-2">{VOTES.rule.noDoes}</p>
      <NeverAgainButton onPress={() => drop('never')} />
    </div>
  )
}
