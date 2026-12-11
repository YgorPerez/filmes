import { useId, useState } from 'react'
import type { SagaCard, SagaChoice, SagaReaders } from '#/content/sagas'
import { buttonVariants } from './session-actions'
import { FilmCover } from './session-marks'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { PostAnswers } from './kit/post-form'
import { Alert } from './kit/status'
import { BusyLabel } from './kit/busy-label'
import { Notice } from './ds/notice'
import { SagaSheet, useSagaMarks } from './saga-sheet'
import { SAGA_SHEET as SHEET } from './saga-sheet.copy'
import { SAGA_PICKER as COPY } from './saga-picker.copy'

// The Sagas (#1490), shared by the screens where someone
// with few Notas says at once what she saw (the guest's "Traga o seu
// gosto" on the Link da Sessão; Avaliar, #1492). The covers of the best
// known Sagas and a name search above them; a tap opens the saga in its
// sheet (`saga-sheet.tsx`, #1513), which posts to `action`; the page says
// what it recorded in a notice above the covers. The screen hands it its readers. Needs
// the JavaScript (Dono, 2026-12-10).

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
function useChosenSaga(
  readers: SagaReaders,
  onPending?: (count: number) => void,
) {
  const [chosen, setChosen] = useState<SagaChoice | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const open = async (saga: string) => {
    setOpening(saga)
    const read = await readers.films(saga)
    setFailed(read === null)
    setChosen(read)
    setOpening(null)
    // Every film she has not seen starts marked.
    onPending?.(read?.films.filter((film) => !film.seen).length ?? 0)
  }
  const close = () => {
    setChosen(null)
    onPending?.(0)
  }
  return { chosen, opening, failed, open, close }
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

/** The name search above the covers: Enter or "Buscar", never the form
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

/** The page's answer to Gravar: a failure stays in the sheet; the saga
 * recorded closes it and says so above the covers. */
function sagaAnswer(
  stayOnPage: boolean,
  failed: (failed: boolean) => void,
  saved: () => void,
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
    return saved
  }
}

/** The opened saga in its sheet, with the marks it keeps. */
function OpenedSaga({
  saga,
  action,
  name,
  stayOnPage,
  onClose,
  onSaved,
  onPending,
}: {
  saga: SagaChoice
  action: string
  name?: string
  stayOnPage: boolean
  onClose: () => void
  onSaved: (message: string) => void
  onPending?: (count: number) => void
}) {
  const marks = useSagaMarks(saga, onPending)
  const [saveFailed, setSaveFailed] = useState(false)
  const count = marks.marked.length
  const answer = sagaAnswer(stayOnPage, setSaveFailed, () => {
    onSaved(SHEET.saved(count, saga.label))
    onClose()
  })
  return (
    <PostAnswers onAnswer={answer}>
      <SagaSheet
        saga={saga}
        action={action}
        name={name}
        onClose={onClose}
        saveFailed={saveFailed}
        marks={marks}
      />
    </PostAnswers>
  )
}

type SagaPickerProps = {
  sagas: ReadonlyArray<SagaCard> | null
  loading?: boolean
  readers: SagaReaders
  /** Where "Pronto" posts. */
  action: string
  name?: string
  stayOnPage?: boolean
  /** How many of the opened saga's films wait for its Gravar, for the
   * page's Pronto bar (#1513). */
  onPending?: (count: number) => void
}

/** The Sagas picker: the search and the covers; a tap opens the
 * saga in its sheet. `sagas` are the best known (null when they could not
 * be read), `loading` while they come. */
export function SagaPicker({
  sagas,
  loading = false,
  readers,
  action,
  name,
  stayOnPage = false,
  onPending,
}: SagaPickerProps) {
  const list = useSagaList(readers)
  const chosen = useChosenSaga(readers, onPending)
  const [saved, setSaved] = useState<string | null>(null)
  return (
    <section aria-labelledby="sagas" className="flex flex-col gap-md">
      <div className="flex flex-col gap-xs">
        <h2 id="sagas" className="text-title-m">
          {COPY.title}
        </h2>
        <p className="max-w-[60ch] text-pretty text-fg-2">{COPY.lead(name)}</p>
      </div>
      {/* What the last Gravar recorded, beside the sagas: a floating toast
          covered a saga's count and the Pronto bar (#1559). */}
      {saved && !chosen.chosen && <Notice tone="ok">{saved}</Notice>}
      {/* The search above the covers (#1595): at the bottom, past a grid
          of sagas, nobody found it. */}
      <SagaSearch list={list} />
      <SagaCovers sagas={sagas} loading={loading} list={list} chosen={chosen} />
      {chosen.chosen && (
        <OpenedSaga
          key={chosen.chosen.id}
          saga={chosen.chosen}
          action={action}
          name={name}
          stayOnPage={stayOnPage}
          onClose={chosen.close}
          onSaved={setSaved}
          onPending={onPending}
        />
      )}
    </section>
  )
}
