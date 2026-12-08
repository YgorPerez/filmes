import type { FilmMatch } from '@filmes/engine'
import { useId, useRef, useState } from 'react'
import type { NominateAnswer } from '#/content/gallery-nominate'
import {
  nominationReply,
  postNominate,
  type SendNominate,
} from './gallery-nominate'
import { readOwnerNominateCheck } from '#/content/nominate-check'
import { buttonVariants } from './session-actions'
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

/** Opens as a modal once mounted; Esc and Fechar close it (`onClose`).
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
  const heading = useId()
  const dialog = useRef<HTMLDialogElement | null>(null)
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
      dialog.current?.close()
    } else setRefused(reply)
  }

  return (
    <dialog
      ref={(element) => {
        dialog.current = element
        if (!element || element.open) return
        if (typeof element.showModal === 'function') element.showModal()
        else element.open = true
        // The sheet opens to type.
        field.current?.focus()
      }}
      aria-labelledby={heading}
      onClose={onClose}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-canvas p-0 text-fg backdrop:bg-raised/80"
    >
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-lg px-2xl pt-lg pb-3xl max-[480px]:px-lg">
        <div className="flex items-start justify-between gap-md">
          <h2
            id={heading}
            className="text-display font-stretch-condensed text-balance"
          >
            {NOMINATE.title}
          </h2>
          {/* The one way back: a button, since the sheet may sit inside
              the Cartaz's form. */}
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className={buttonVariants({ variant: 'option' })}
          >
            {NOMINATE.close}
          </button>
        </div>
        <p className="max-w-[60ch] text-pretty text-fg-2">
          {NOMINATE.sheetLead}
        </p>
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
    </dialog>
  )
}
