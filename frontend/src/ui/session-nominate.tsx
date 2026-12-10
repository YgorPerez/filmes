import type { FilmMatch } from '@filmes/engine'
import { useRef, useState } from 'react'
import type { NominateAnswer } from '#/content/gallery-nominate'
import {
  nominationReply,
  postNominate,
  type SendNominate,
} from './gallery-nominate'
import { readOwnerNominateCheck } from '#/content/nominate-check'
import { Sheet } from './ds/sheet'
import { FIELD } from './kit/field'
import { searchFilms, type SearchAnswer } from './kit/film-search'
import { useLiveSearch } from './kit/live-search'
import { Alert } from './kit/status'
import { NOMINATE } from './nominate.copy'
import {
  NominateButton,
  NominateResults,
  useNominationCheck,
  type CheckNominations,
} from './nominate-results'
import { foundTitle } from './search-items'

// The Dono's Indicação on her Cartaz (#935): a sheet over the page with
// the Catálogo search that runs as she types (the app's, #235), the films
// marked with why they would not enter (#1077), and "Indicar" on each.
// It posts as her, as the Galeria's poster menu does (#567); the engine's refusal stays in the sheet, and the film that
// went in closes it with the reply (`onDone`). Before the JavaScript, the
// menu's row leads to the link's Indicação page instead.

type NominateSheetProps = {
  session: string
  onClose: () => void
  onDone: (reply: string) => void
  send?: SendNominate
  search?: (text: string) => Promise<SearchAnswer | null>
  check?: CheckNominations
}

/** The app's check: the logged-in Dono in `session`. */
const ownerCheck =
  (session: string): CheckNominations =>
  (films) =>
    readOwnerNominateCheck({ data: { sessao: session, filmes: films } })

/** The design system's sheet (#1342), open once mounted; Esc, Fechar, a
 * tap outside and a drag down close it (`onClose`).
 * `onDone` gets the reply once a film went in. `send`, `search` and
 * `check` are the app's unless a story gives its own. */
export function NominateSheet({
  session,
  onClose,
  onDone,
  send = postNominate,
  search = searchFilms,
  check,
}: NominateSheetProps) {
  const field = useRef<HTMLInputElement | null>(null)
  const [checkFilms] = useState(() => check ?? ownerCheck(session))
  const { refusals, hear } = useNominationCheck(checkFilms)
  const { query, setQuery, answer, searching } = useLiveSearch(
    true,
    '',
    null,
    search,
    hear,
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)

  const nominate = async (film: FilmMatch) => {
    const form = new FormData()
    form.append('sessao', session)
    form.append('filme', film.id)
    setBusy(film.id)
    setRefused(null)
    const answer: NominateAnswer = await send(form)
    setBusy(null)
    const reply = nominationReply(foundTitle(film).title, answer)
    if ('nominated' in answer) {
      onDone(reply)
      onClose()
    } else setRefused(reply)
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={NOMINATE.title}
      size="tall"
      initialFocus={field}
    >
      <div className="flex flex-col gap-lg">
        <p className="max-w-[60ch] text-pretty text-fg-2">{NOMINATE.lead}</p>
        <label className="flex flex-col gap-xs">
          <span className="text-control-s">{NOMINATE.label}</span>
          <input
            ref={field}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            className={`${FIELD} w-full`}
          />
        </label>
        {refused !== null && <Alert>{refused}</Alert>}
        <div aria-live="polite" className="flex flex-col gap-sm">
          {searching && <p className="text-fg-2">{NOMINATE.searching}</p>}
          {answer && (
            <NominateResults
              answer={answer}
              refusals={refusals}
              action={(film, wontEnter) => (
                <NominateButton
                  film={film}
                  busy={busy}
                  wontEnter={wontEnter}
                  onNominate={nominate}
                />
              )}
            />
          )}
        </div>
      </div>
    </Sheet>
  )
}
