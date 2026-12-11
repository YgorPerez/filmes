import { useId, useState } from 'react'
import type { SagaCard, SagaChoice, SagaReaders } from '#/content/sagas'
import { buttonVariants } from './session-actions'
import { FilmCover } from './session-marks'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { KitIcon as Icon } from './kit/icon'
import { PostAnswers, PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { BusyLabel } from './kit/busy-label'
import { CHOSEN_CHECKED } from './ds/chosen'
import { RatingScale } from './rating-scale'
import { SAGA_PICKER as COPY } from './saga-picker.copy'

// "Já vi a saga inteira" (#1490), shared by the screens where someone
// with few Notas says at once what she saw (the guest's "Traga o seu
// gosto" on the Link da Sessão; Avaliar, #1492). The covers of the best
// known Sagas and a name search under them; a tap opens the saga's films,
// all checked, she unchecks what she did not see and may give any of them
// a Nota, and "Pronto" posts `saga`, each checked `filme` and its
// `nota-<id>` to `action`, which records them by `recordSeenBatch`. The
// screen hands it its readers. Needs the JavaScript (Dono, 2026-12-10).

type Search = { query: string; found: ReadonlyArray<SagaCard> | null }

/** The covers she can open: the best known, or a search's. */
function useSagaList(readers: SagaReaders) {
  const [search, setSearch] = useState<Search | null>(null)
  const [busy, setBusy] = useState(false)
  const [short, setShort] = useState(false)
  const find = async (typed: string) => {
    const query = typed.trim()
    setShort(query.length < 2)
    if (query.length < 2) return
    setBusy(true)
    await readers
      .search(query)
      .catch(() => null)
      .then((found) => setSearch({ query, found }))
      .finally(() => setBusy(false))
  }
  return { search, busy, short, find, reset: () => setSearch(null) }
}

/** The saga she tapped, read for her. */
function useChosenSaga(readers: SagaReaders) {
  const [chosen, setChosen] = useState<SagaChoice | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const open = async (saga: string) => {
    setOpening(saga)
    const read = await readers.films(saga)
    setFailed(read === null)
    setChosen(read)
    setOpening(null)
  }
  return { chosen, opening, failed, open, close: () => setChosen(null) }
}

/** One saga's cover: a button that opens its films. */
function SagaCover({
  saga,
  opening,
  onOpen,
}: {
  saga: SagaCard
  opening: boolean
  onOpen: () => void
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        disabled={opening}
        aria-label={COPY.open(saga.label, saga.films)}
        aria-busy={opening || undefined}
        className="flex w-full min-w-0 cursor-pointer flex-col gap-2xs rounded-md border-2 border-transparent p-2xs text-left transition-[border-color] duration-(--duration-state) hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-progress"
      >
        <FilmCover
          poster={saga.poster}
          title={saga.label}
          sizes="(min-width: 560px) 140px, 30vw"
          className="w-full"
        />
        <span className="line-clamp-2 min-w-0 text-caption font-bold text-fg">
          {saga.label}
        </span>
        <span className="text-caption text-fg-2">{COPY.films(saga.films)}</span>
      </button>
    </li>
  )
}

/** The name search under the covers: Enter or "Buscar", never the form
 * around it. */
function SagaSearch({ list }: { list: ReturnType<typeof useSagaList> }) {
  const [typed, setTyped] = useState('')
  const problem = useId()
  const error = list.short ? COPY.short : undefined
  return (
    <div className="flex flex-col gap-sm">
      <FieldLabel
        label={COPY.search}
        hint={COPY.searchHint}
        error={error ? { id: problem, text: error } : undefined}
      >
        <input
          type="search"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            void list.find(typed)
          }}
          enterKeyHint="search"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? problem : undefined}
          className={FIELD}
        />
      </FieldLabel>
      <button
        type="button"
        onClick={() => void list.find(typed)}
        disabled={list.busy}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        <BusyLabel
          busy={list.busy}
          label={COPY.searchButton}
          pending={COPY.searching}
        />
      </button>
    </div>
  )
}

/** The covers shown: a search's, or the best known; what is missing,
 * said. */
function SagaCovers({
  sagas,
  loading,
  list,
  chosen,
}: {
  sagas: ReadonlyArray<SagaCard> | null
  loading: boolean
  list: ReturnType<typeof useSagaList>
  chosen: ReturnType<typeof useChosenSaga>
}) {
  const { search } = list
  const shown = search ? search.found : sagas
  return (
    <div className="flex flex-col gap-md">
      {loading && !search ? (
        <p className="text-fg-2" role="status">
          {COPY.loading}
        </p>
      ) : shown === null ? (
        <Alert>{COPY.failed}</Alert>
      ) : shown.length === 0 && search ? (
        <p className="text-fg-2" role="status">
          {COPY.none(search.query)}
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-sm sm:grid-cols-4">
          {shown.map((saga) => (
            <SagaCover
              key={saga.id}
              saga={saga}
              opening={chosen.opening === saga.id}
              onOpen={() => void chosen.open(saga.id)}
            />
          ))}
        </ul>
      )}
      {chosen.failed && <Alert>{COPY.failed}</Alert>}
      {search && (
        <button
          type="button"
          onClick={list.reset}
          className={buttonVariants({
            variant: 'link',
            className: 'self-start',
          })}
        >
          {COPY.famous}
        </button>
      )}
    </div>
  )
}

/** One film of the opened saga: checked, unless she has it already; its
 * Nota folded under it, on the shared Escala de nota. */
function SagaFilmRow({
  film,
  name,
}: {
  film: SagaChoice['films'][number]
  name?: string
}) {
  const title = COPY.year(film.title, film.year)
  return (
    <li className="flex flex-col gap-xs border-line not-first:border-t not-first:pt-sm">
      <label
        className={`flex min-h-touch cursor-pointer items-center gap-sm rounded-md border-2 border-transparent px-sm ${CHOSEN_CHECKED}`}
      >
        <input
          type="checkbox"
          name="filme"
          value={film.id}
          defaultChecked
          disabled={film.seen}
          className="size-5 shrink-0 accent-brand"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-pretty">{title}</span>
          {film.seen && (
            <span className="block text-caption font-normal text-fg-2">
              {COPY.seen(name)}
            </span>
          )}
        </span>
      </label>
      {!film.seen && (
        <details className="group px-sm">
          <summary className="inline-flex min-h-touch cursor-pointer list-none items-center gap-2xs text-caption font-bold text-fg underline underline-offset-2 select-none [&::-webkit-details-marker]:hidden">
            {COPY.rate}
            <Icon
              name="chevron"
              className="size-4 text-fg-2 transition-[rotate] group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="pt-xs">
            <RatingScale
              name={`nota-${film.id}`}
              label={COPY.rating(title)}
              none={COPY.noRating}
              ends={false}
            />
          </div>
        </details>
      )}
    </li>
  )
}

/** Whether some film is still checked: "Pronto" with none says so. */
const someChecked = (form: HTMLFormElement) =>
  form.querySelector('input[name="filme"]:checked:not(:disabled)') !== null

type ChosenSagaProps = {
  saga: SagaChoice
  action: string
  onBack: () => void
  name?: string
  saveFailed: boolean
}

/** The opened saga: its films to uncheck, and "Pronto". */
function ChosenSaga({
  saga,
  action,
  onBack,
  name,
  saveFailed,
}: ChosenSagaProps) {
  const [empty, setEmpty] = useState(false)
  return (
    <PostForm
      action={action}
      label={COPY.title}
      check={(form) => {
        const ok = someChecked(form)
        setEmpty(!ok)
        return ok
      }}
      className="flex flex-col gap-md"
    >
      {(busy) => (
        <>
          <input type="hidden" name="saga" value={saga.id} />
          <h3
            tabIndex={-1}
            ref={(el) => el?.focus()}
            className="text-title-m text-balance outline-none"
          >
            {saga.label}
          </h3>
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {COPY.chosenLead(name)}
          </p>
          <ul className="flex flex-col gap-sm">
            {saga.films.map((film) => (
              <SagaFilmRow key={film.id} film={film} name={name} />
            ))}
          </ul>
          {saveFailed && <Alert>{COPY.saveFailed}</Alert>}
          {empty && <Alert>{COPY.nothing}</Alert>}
          <div className="flex flex-wrap items-center gap-md">
            <button type="submit" disabled={busy} className={buttonVariants()}>
              <BusyLabel busy={busy} label={COPY.done} pending={COPY.sending} />
            </button>
            <button
              type="button"
              onClick={onBack}
              className={buttonVariants({ variant: 'link' })}
            >
              {COPY.other}
            </button>
          </div>
        </>
      )}
    </PostForm>
  )
}

function sagaAnswer(
  stayOnPage: boolean,
  label: string | undefined,
  name: string | undefined,
  failed: (failed: boolean) => void,
  saved: (message: string) => void,
  close: () => void,
) {
  return (to: string) => {
    if (!stayOnPage) return false
    const status = new URLSearchParams(to.split('?')[1]?.split('#')[0]).get(
      'saga',
    )
    if (status === 'falha') {
      failed(true)
      return true
    }
    if (status !== 'gravada') return false
    return () => {
      if (label !== undefined) saved(COPY.saved(label, name))
      close()
    }
  }
}

type SagaPickerProps = {
  sagas: ReadonlyArray<SagaCard> | null
  loading?: boolean
  readers: SagaReaders
  /** Where "Pronto" posts. */
  action: string
  name?: string
  stayOnPage?: boolean
}

/** "Já vi a saga inteira": the covers and the search, or the saga she
 * opened. `sagas` are the best known (null when they could not be read),
 * `loading` while they come. */
export function SagaPicker({
  sagas,
  loading = false,
  readers,
  action,
  name,
  stayOnPage = false,
}: SagaPickerProps) {
  const list = useSagaList(readers)
  const chosen = useChosenSaga(readers)
  const [saved, setSaved] = useState<string | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const close = () => {
    setSaveFailed(false)
    chosen.close()
  }
  const answer = sagaAnswer(
    stayOnPage,
    chosen.chosen?.label,
    name,
    setSaveFailed,
    setSaved,
    close,
  )
  return (
    <section aria-labelledby="sagas" className="flex flex-col gap-md">
      <div className="flex flex-col gap-xs">
        <h2 id="sagas" className="text-title-m">
          {COPY.title}
        </h2>
        {!chosen.chosen && (
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {COPY.lead(name)}
          </p>
        )}
      </div>
      {chosen.chosen ? (
        <PostAnswers onAnswer={answer}>
          <ChosenSaga
            saga={chosen.chosen}
            action={action}
            onBack={close}
            name={name}
            saveFailed={saveFailed}
          />
        </PostAnswers>
      ) : (
        <>
          {saved && (
            <p role="status" className="text-fg">
              {saved}
            </p>
          )}
          <SagaCovers
            sagas={sagas}
            loading={loading}
            list={list}
            chosen={chosen}
          />
          <SagaSearch list={list} />
        </>
      )}
    </section>
  )
}
