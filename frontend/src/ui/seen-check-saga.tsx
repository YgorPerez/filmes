// Quem já viu? by saga (#1491): 2 or more of a Presente's films of one Saga
// are one cover in her grid, "Saga Trilogia do Cais: 4 filmes"; marked, the
// whole saga opens under the grid as a checked list, to uncheck what she
// didn't see. The checked films post as `filme` with the single ones, so
// "Pronto" records them together through `answerSeenCheck`. Its own piece,
// beside the saga picker of #1490, so the two lists can become one.
import { useState } from 'react'
import type { SeenCheckFilm, SeenCheckSaga } from '@filmes/engine'
import { FilmCover } from './session-marks'
import { SEEN_CHECK } from './seen-check.copy'
import { CHOSEN_CHECKED } from './ds/chosen'

const sagaAnchor = (person: string, saga: string) => `saga-${person}-${saga}`

/** The films of `saga` she has not seen yet: the ones a mark can post. */
const unseen = (saga: SeenCheckSaga) => saga.films.filter((f) => !f.seen)

/** The marked sagas and the films she unchecked in their lists. */
export function useSagaMarks(sagas: ReadonlyArray<SeenCheckSaga>) {
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const flip = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set)
    if (on) next.add(id)
    else next.delete(id)
    return next
  }
  const checked = (saga: SeenCheckSaga) =>
    unseen(saga).filter((f) => !off.has(f.id)).length
  return {
    marked,
    off,
    checked,
    /** How many films the marked sagas post. */
    count: sagas
      .filter((s) => marked.has(s.id))
      .reduce((sum, s) => sum + checked(s), 0),
    toggle: (id: string, on: boolean) => setMarked((was) => flip(was, id, on)),
    toggleFilm: (id: string, on: boolean) =>
      setOff((was) => flip(was, id, !on)),
  }
}

export type SagaMarks = ReturnType<typeof useSagaMarks>

/** The saga's one cover in the grid: the poster of its first film there,
 * a checkbox in the corner as on a film's tile; marked, a link under it
 * goes to its list under the grid. */
export function SagaTile({
  saga,
  cover,
  person,
  marks,
  dense,
}: {
  saga: SeenCheckSaga
  /** Her first film of the saga in the grid. */
  cover: SeenCheckFilm
  person: string
  marks: SagaMarks
  dense: boolean
}) {
  const name = SEEN_CHECK.saga(saga.label, saga.films.length)
  return (
    <li className="flex min-w-0 flex-col gap-2xs">
      <label
        className={`group/tile flex min-w-0 cursor-pointer flex-col gap-2xs rounded-md border-2 border-transparent p-2xs ${CHOSEN_CHECKED}`}
      >
        <span className="relative">
          <FilmCover
            poster={cover.poster}
            title={saga.label}
            sizes={
              dense
                ? '(min-width: 560px) 96px, 30vw'
                : '(min-width: 560px) 120px, 45vw'
            }
            className="w-full [&_.cover-title]:pt-7"
          />
          <input
            type="checkbox"
            aria-label={name}
            onChange={(e) => marks.toggle(saga.id, e.target.checked)}
            className="absolute top-xs right-xs size-5 accent-brand"
          />
        </span>
        <span
          aria-hidden="true"
          className="line-clamp-2 min-w-0 text-caption text-fg-2 group-has-checked/tile:text-fg"
        >
          {name}
        </span>
      </label>
      {marks.marked.has(saga.id) && (
        <a
          href={`#${sagaAnchor(person, saga.id)}`}
          className="inline-flex min-h-touch items-center px-2xs text-caption font-bold text-fg underline underline-offset-2"
        >
          {SEEN_CHECK.sagaTile(marks.checked(saga), unseen(saga).length)}
        </a>
      )}
    </li>
  )
}

/** One marked saga's list under the grid: every film of it in release
 * order, checked; one she has a Já visto of stays checked and is not
 * posted. */
function SagaList({
  saga,
  person,
  marks,
}: {
  saga: SeenCheckSaga
  person: string
  marks: SagaMarks
}) {
  return (
    <fieldset id={sagaAnchor(person, saga.id)} className="scroll-mt-lg">
      <legend className="mb-xs text-pretty text-fg">
        {SEEN_CHECK.sagaLead(saga.label)}
      </legend>
      <ul className="flex flex-col">
        {saga.films.map((film) => (
          <li key={film.id}>
            <label className="flex min-h-touch cursor-pointer items-center gap-sm">
              <input
                type="checkbox"
                name={film.seen ? undefined : 'filme'}
                value={film.id}
                checked={film.seen || !marks.off.has(film.id)}
                disabled={film.seen}
                onChange={(e) => marks.toggleFilm(film.id, e.target.checked)}
                className="size-5 shrink-0 accent-brand"
              />
              <span className="min-w-0 text-pretty">
                {SEEN_CHECK.film(film.title, film.year)}
                {film.seen && (
                  <span className="text-fg-2"> · {SEEN_CHECK.sagaSeen}</span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  )
}

/** The marked sagas' lists, after the grid, in the grid's order. */
export function MarkedSagas({
  sagas,
  person,
  marks,
}: {
  sagas: ReadonlyArray<SeenCheckSaga>
  person: string
  marks: SagaMarks
}) {
  const open = sagas.filter((s) => marks.marked.has(s.id))
  if (open.length === 0) return null
  return (
    <div className="flex flex-col gap-lg">
      {open.map((saga) => (
        <SagaList key={saga.id} saga={saga} person={person} marks={marks} />
      ))}
    </div>
  )
}

type Tile =
  | { kind: 'film'; film: SeenCheckFilm }
  | { kind: 'saga'; saga: SeenCheckSaga; cover: SeenCheckFilm }

/** The grid's tiles in order: a film, or the saga cover in the place of
 * its first film there; its other films go under the cover. */
export function gridTiles(
  films: ReadonlyArray<SeenCheckFilm>,
  sagas: ReadonlyArray<SeenCheckSaga>,
): Tile[] {
  const sagaOf = new Map(
    sagas.flatMap((saga) => saga.listed.map((id) => [id, saga] as const)),
  )
  const shown = new Set<string>()
  return films.flatMap((film): Tile[] => {
    const saga = sagaOf.get(film.id)
    if (saga === undefined) return [{ kind: 'film', film }]
    if (shown.has(saga.id)) return []
    shown.add(saga.id)
    return [{ kind: 'saga', saga, cover: film }]
  })
}
