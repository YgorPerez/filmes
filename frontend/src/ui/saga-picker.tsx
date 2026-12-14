import { useEffect, useRef, useState } from 'react'
import type { SagaCard, SagaChoice, SagaReaders } from '#/content/sagas'
import { buttonVariants } from './session-actions'
import { FilmCover } from './session-marks'
import { TextField } from './ds/field'
import { PostAnswers } from './post-form'
import { Alert } from './ds/status'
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

/** How long the search waits after the last key, as Explorar's. */
const TYPE_DELAY = 300

/** The covers she can open: the best known, or a search's. It searches
 * as she types, a beat after the last key (#1653); Enter at once. Only
 * the last search typed shows, whatever order the answers come in. */
function useSagaList(readers: SagaReaders) {
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState<Search | null>(null)
  const [busy, setBusy] = useState(false)
  const [short, setShort] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef('')
  useEffect(() => () => clearTimeout(timer.current), [])
  const find = async (text: string, now: boolean) => {
    clearTimeout(timer.current)
    const query = text.trim()
    latest.current = query
    // A letter is too few: said on Enter; while she types, the best known.
    setShort(now && query.length === 1)
    if (query.length < 2) {
      setBusy(false)
      setSearch(null)
      return
    }
    setBusy(true)
    const found = await readers.search(query).catch(() => null)
    if (latest.current !== query) return
    setSearch({ query, found })
    setBusy(false)
  }
  const type = (text: string) => {
    setTyped(text)
    setShort(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void find(text, false), TYPE_DELAY)
  }
  const reset = () => {
    setTyped('')
    void find('', false)
  }
  return { typed, search, busy, short, find, type, reset }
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

/** The name search above the covers (#1653): the design system's
 * rounded field with its icon, that searches as she types; Enter at once,
 * never the form around it. "Buscar" is only for a browser without the
 * script. */
function SagaSearch({ list }: { list: ReturnType<typeof useSagaList> }) {
  return (
    <div className="flex flex-col gap-sm">
      <TextField
        type="search"
        icon="search"
        label={COPY.search}
        hideLabel
        placeholder={COPY.searchPlaceholder}
        error={list.short ? COPY.short : undefined}
        value={list.typed}
        onChange={(e) => list.type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          void list.find(e.currentTarget.value, true)
        }}
        enterKeyHint="search"
        autoComplete="off"
        aria-busy={list.busy || undefined}
      />
      <button
        type="button"
        onClick={() => void list.find(list.typed, true)}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start scripting:hidden',
        })}
      >
        {COPY.searchButton}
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
  guest,
  action,
  name,
  stayOnPage,
  onClose,
  onSaved,
  onPending,
}: {
  saga: SagaChoice
  guest?: boolean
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
        guest={guest}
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
  guest?: boolean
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
  guest,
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
          guest={guest}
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
