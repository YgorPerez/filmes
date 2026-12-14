import type { FilmMatch } from '@filmes/engine'
import { YOUR_NOMINATION } from '#/content/nominate-address'
import {
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { FIELD, FIELD_LENS_ROOM, SEARCH_LENS } from './ds/field-class'
import { InlineIcon } from './ds/icons'
import type { SearchAnswer } from './film-search'
import { useSearchCovers } from './search-covers'
import { Alert } from './ds/status'
import { NOMINATE } from './nominate.copy'
import { filmItem, foundTitle } from './search-items'
import { buttonVariants } from './session-actions'
import { SearchResultRow } from './search-result-row'
import { BusyLabel } from './ds/busy-label'

// The films of an Indicação's search (#1077), the same on the Cartaz's
// sheet and on the Link da Sessão: the Catálogo's result row (#924), and
// on each film that would not enter, why ("Não entra: Veto de Iara a
// terror"), from the engine's check, before anyone taps Indicar. The
// Indicar itself is the screen's: a button that posts in the background,
// or the plain form before the JavaScript.

/** The Indicação's search field, on the sheet and on the link's page: the
 * label above, the lens and an example inside (#1458). */
export function NominateField({
  className = '',
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  ref?: Ref<HTMLInputElement>
}) {
  return (
    <label className={`flex flex-col gap-xs ${className}`}>
      <span className="text-control-s">{NOMINATE.label}</span>
      <span className="relative flex">
        <InlineIcon name="search" className={SEARCH_LENS} />
        <input
          type="search"
          autoComplete="off"
          placeholder={CATALOG_SEARCH.placeholder}
          className={`${FIELD} ${FIELD_LENS_ROOM} w-full`}
          {...input}
        />
      </span>
    </label>
  )
}

/** Film → why it would not enter; a film that would is not in it. */
export type NominateRefusals = Readonly<Record<string, string>>

/** Asks the engine which of `films` would not enter. */
export type CheckNominations = (
  films: readonly string[],
) => Promise<NominateRefusals>

/** The ids of the films `answer` found, as one key. */
const filmsOf = (answer: SearchAnswer | null) =>
  answer && 'found' in answer
    ? answer.found.films.map((film) => film.id).join(' ')
    : ''

/** The films the check marked so far, and `hear`, for each answer of the
 * search as it lands (`useLiveSearch`'s `onLand`): each search is checked
 * once, after its films show, so the results never wait on it. The first
 * answer is the page's, checked on the server (`initial`). */
export function useNominationCheck(
  check: CheckNominations | undefined,
  /** What the page already checked of its first answer on the server. */
  initial?: NominateRefusals,
): {
  refusals: NominateRefusals
  hear: (answer: SearchAnswer | null) => void
} {
  const [refusals, setRefusals] = useState<Record<string, string>>(() => ({
    ...initial,
  }))
  const checked = useRef(new Set<string>())
  const hear = (answer: SearchAnswer | null) => {
    const films = filmsOf(answer)
    if (!check || films === '' || checked.current.has(films)) return
    checked.current.add(films)
    // Each answer only adds marks, so a late one lands too.
    check(films.split(' ')).then(
      (found) => setRefusals((before) => ({ ...before, ...found })),
      () => undefined,
    )
  }
  return { refusals, hear }
}

/** The Indicar that posts in the background: off while one posts, and
 * on a film the check refused, where it reads "Não entra" (#1425); the
 * one she tapped says "Indicando…" while it posts. */
export function NominateButton({
  film,
  busy,
  wontEnter,
  onNominate,
}: {
  film: FilmMatch
  busy: string | null
  wontEnter: boolean
  onNominate: (film: FilmMatch) => void
}) {
  return (
    <button
      type="button"
      aria-label={NOMINATE.buttonName(foundTitle(film).title, wontEnter)}
      disabled={busy !== null || wontEnter}
      onClick={() => onNominate(film)}
      className={buttonVariants({ variant: 'commit' })}
    >
      <BusyLabel
        busy={busy === film.id}
        label={
          busy === film.id ? NOMINATE.sending : NOMINATE.buttonLabel(wontEnter)
        }
        pending={NOMINATE.sending}
      />
    </button>
  )
}

/** Her own Indicação, already in: its button says so, off (#1298,
 * #1357), where the others' Indicar stands. */
function YoursButton() {
  return (
    <button
      type="button"
      disabled
      className={buttonVariants({ variant: 'commit' })}
    >
      {NOMINATE.yours}
    </button>
  )
}

/** The films that would enter first, the refused after, each part in
 * the search's order (#1238): the first row is one she can tap. */
const enteringFirst = (
  films: readonly FilmMatch[],
  refusals: NominateRefusals,
) => [
  ...films.filter((f) => refusals[f.id] === undefined),
  ...films.filter((f) => refusals[f.id] !== undefined),
]

/** The search's films, each with its Indicar (`action`, told whether the
 * check refused the film); the one she nominated says "Indicado por
 * você", off. */
export function NominateResults({
  answer,
  refusals,
  action,
}: {
  answer: SearchAnswer
  refusals: NominateRefusals
  action: (film: FilmMatch, refused: boolean) => ReactNode
}) {
  const films = 'found' in answer ? answer.found.films : []
  const covers = useSearchCovers(films.map((f) => f.id))
  if ('refused' in answer)
    return (
      <Alert>
        {answer.refused === 'curta' ? NOMINATE.short : NOMINATE.unavailable}
      </Alert>
    )
  if (films.length === 0) return <p className="text-fg-2">{NOMINATE.none}</p>
  return (
    <ul className="flex flex-col">
      {enteringFirst(films, refusals).map((film) => {
        const why = refusals[film.id]
        return (
          <li
            key={film.id}
            className="flex flex-wrap items-center justify-between gap-sm border-b border-line py-sm last:border-b-0"
          >
            <SearchResultRow
              item={filmItem(film)}
              poster={covers[film.id] ?? null}
              below={
                // Why it would not enter, on a line of its own (#1425): a
                // fact of the film, not an error of hers (#1238), and the
                // button beside it says "Não entra".
                why === undefined || why === YOUR_NOMINATION ? undefined : why
              }
            />
            {why === YOUR_NOMINATION ? (
              <YoursButton />
            ) : (
              action(film, why !== undefined)
            )}
          </li>
        )
      })}
    </ul>
  )
}
