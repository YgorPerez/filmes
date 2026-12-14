import { linkSagaSubmit, ownerSagaSubmit } from '#/content/taste-mutations'
import { useState, useEffect, useRef } from 'react'
import type {
  SagaChoice,
  SagaFilmRow,
  SagaCard,
  SagaReaders,
} from '#/content/sagas'
import { Button } from './ds/button'
import { CHOSEN_PRESSED } from './ds/chosen'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Sheet } from './ds/sheet'
import { ValidatedForm, PostAnswers } from './post-form'
import { Alert } from './ds/status'
import { BusyLabel } from './ds/busy-label'
import { RatingScale } from './rating-scale'
import { FilmCover } from './session-marks'
import { buttonVariants } from './session-actions'
import { TextField } from './ds/field'
import { Notice } from './ds/notice'

// The Sagas picker (#1490): the covers of the best-known Sagas, a
// name search; a tap opens the saga's sheet (#1513). She may not know the app.

const SAGA_PICKER = {
  // The title says what a tap does, as the lead and the sheet: the films
  // come marked and she unmarks what she did not see (#1559).
  title: 'Viu uma saga? Marque de uma vez',
  lead: (name = 'você') =>
    `Toque numa saga: os filmes dela vêm marcados como vistos. Desmarque os que ${name} não viu.`,
  films: (count: number) => (count === 1 ? '1 filme' : `${count} filmes`),
  /** A cover's name for the screen reader. */
  open: (label: string, count: number) =>
    `${label}, ${count === 1 ? '1 filme' : `${count} filmes`}`,
  search: 'Buscar uma saga pelo nome',
  /** In the field, as Explorar's: the label is for the screen reader. */
  searchPlaceholder: 'Buscar uma saga, como Harry Potter',
  /** Only without the script: with it, the field searches as she types
   * (#1653). */
  searchButton: 'Buscar',
  short: 'Escreva pelo menos 2 letras.',
  none: (query: string) => `Nenhuma saga com “${query}”.`,
  famous: 'Ver as mais conhecidas',
  loading: 'Trazendo as sagas…',
  failed: 'Não deu para trazer as sagas agora.',
} as const

// The saga's sheet (#1513): which films of the saga she saw, then a Nota
// for each, one at a time. She may not know the app.

const films = (count: number) => (count === 1 ? '1 filme' : `${count} filmes`)

const SAGA_SHEET = {
  seenStep: (name = 'você') =>
    name === 'você' ? 'Quais você viu?' : `Quais ${name} viu?`,
  seenLead: (name = 'você') =>
    `Todos vêm marcados como vistos. Toque num filme que ${name} não viu para desmarcar.`,
  marked: (marked: number, total: number) =>
    `${marked} de ${total} ${total === 1 ? 'marcado' : 'marcados'}`,
  all: 'Marcar todos',
  none: 'Nenhum',
  already: 'já visto',
  next: 'Próximo',
  nothing: 'Marque pelo menos um filme que ainda não está no gosto.',
  rateStep: 'Quer dar nota?',
  rateLead: 'É opcional: dê uma nota ou pule.',
  position: (at: number, total: number) => `${at} de ${total}`,
  rating: (film: string) => `Nota de ${film}`,
  skip: 'Pular',
  /** Back one film in step 2 (#1559). */
  previous: 'Voltar um filme',
  endStep: 'Pronto para gravar',
  /** What Gravar will record, on the step that ends the Notas. */
  ended: (marked: number, given: number) =>
    `${films(marked)} ${marked === 1 ? 'entra' : 'entram'} como ${marked === 1 ? 'visto' : 'vistos'}, ${
      given === 0
        ? 'sem nota'
        : given === marked
          ? marked === 1
            ? 'com nota'
            : 'todos com nota'
          : `${given} com nota`
    }.`,
  /** A film of the summary: its Nota, or none. */
  summaryRating: (rating: number | undefined) =>
    rating === undefined ? 'sem nota' : `nota ${rating}`,
  back: 'Voltar aos filmes',
  saveBare: 'Gravar sem notas',
  save: 'Gravar',
  sending: 'Gravando…',
  /** The page's toast once the saga is recorded. */
  saved: (count: number, saga: string) =>
    `${films(count)} de ${saga} ${count === 1 ? 'marcado' : 'marcados'} como ${count === 1 ? 'visto' : 'vistos'}.`,
  saveFailed: 'Não deu para gravar a saga. Tente de novo.',
} as const

// The saga she opened in the Sagas picker (#1513), in the house
// sheet: never a list unfolded in the page. Step 1 is the saga's covers in
// release order, all marked; a tap unmarks or marks one. Step 2 gives a
// Nota to the marked films one at a time, each one optional, and "Gravar"
// posts the saga, each marked `filme` and its `nota-<id>` to `action` in
// one write (`recordSeenBatch`). "Voltar um filme" goes back one film, and
// after the last the sheet says what Gravar records (#1559). A film she has already is marked and
// left out of the post. Needs the JavaScript, as the picker (Dono,
// 2026-12-11).

/** What she can still change: the films not in her taste yet. */
const open = (saga: SagaChoice) => saga.films.filter((film) => !film.seen)

const yearOf = (film: SagaFilmRow) =>
  film.year === null ? film.title : `${film.title} (${film.year})`

/** The marks and the Notas of the sheet. `onCount` hears how many films
 * are marked after each change, for the page's Pronto bar. */
function useSagaMarks(saga: SagaChoice, onCount?: (count: number) => void) {
  const [unmarked, setUnmarked] = useState<ReadonlySet<string>>(new Set())
  const [ratings, setRatings] = useState<Readonly<Record<string, number>>>({})
  const marked = open(saga).filter((film) => !unmarked.has(film.id))
  const change = (next: ReadonlySet<string>) => {
    setUnmarked(next)
    onCount?.(open(saga).filter((film) => !next.has(film.id)).length)
  }
  const toggle = (id: string) => {
    const next = new Set(unmarked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    change(next)
  }
  const setAll = (on: boolean) =>
    change(new Set(on ? [] : open(saga).map((film) => film.id)))
  const rate = (id: string, rating: number) =>
    setRatings({ ...ratings, [id]: rating })
  return { unmarked, marked, ratings, toggle, setAll, rate }
}

type Marks = ReturnType<typeof useSagaMarks>

/** One cover of step 1: a toggle, marked by the velvet and a ✓. */
function SeenCover({
  film,
  on,
  onToggle,
}: {
  film: SagaFilmRow
  on: boolean
  onToggle: () => void
}) {
  const title = yearOf(film)
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-pressed={on}
        aria-label={film.seen ? `${title}, ${SAGA_SHEET.already}` : title}
        disabled={film.seen}
        onClick={onToggle}
        className={cx(
          'relative flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-md border-2 border-transparent p-1 text-left transition-[border-color] duration-(--duration-state) hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-default',
          CHOSEN_PRESSED,
        )}
      >
        {/* The ✓ sits at the cover's foot: at its top it hid the title
            the spine writes there (#1559). */}
        <span className="relative block w-full">
          <FilmCover
            poster={film.poster ?? null}
            title={film.title}
            sizes="(min-width: 640px) 140px, 30vw"
            className={cx('w-full', !on && 'opacity-40')}
          />
          <span
            aria-hidden="true"
            className={cx(
              'absolute right-1.5 bottom-1.5 grid size-7 place-items-center rounded-full border-2',
              on
                ? 'border-brand bg-brand text-on-brand'
                : 'border-line-strong bg-raised text-transparent',
            )}
          >
            <Icon name="check" size={16} />
          </span>
        </span>
        <span className="line-clamp-2 min-w-0 text-caption text-fg">
          {title}
        </span>
        {film.seen && (
          <span className="text-caption font-normal text-fg-2">
            {SAGA_SHEET.already}
          </span>
        )}
      </button>
    </li>
  )
}

/** Step 1: which films she saw. */
function SeenStep({
  saga,
  marks,
  name,
}: {
  saga: SagaChoice
  marks: Marks
  name?: string
}) {
  const total = saga.films.length
  const count = total - marks.unmarked.size
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-title-m">{SAGA_SHEET.seenStep(name)}</h3>
        <p className="text-body-m text-pretty text-fg-2">
          {SAGA_SHEET.seenLead(name)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p aria-live="polite" className="flex-1 text-body-m tabular-nums">
          {SAGA_SHEET.marked(count, total)}
        </p>
        <Button variant="quiet" onClick={() => marks.setAll(true)}>
          {SAGA_SHEET.all}
        </Button>
        <Button variant="quiet" onClick={() => marks.setAll(false)}>
          {SAGA_SHEET.none}
        </Button>
      </div>
      <ul className="grid grid-cols-3 gap-2 min-[640px]:grid-cols-4">
        {saga.films.map((film) => (
          <SeenCover
            key={film.id}
            film={film}
            on={film.seen || !marks.unmarked.has(film.id)}
            onToggle={() => marks.toggle(film.id)}
          />
        ))}
      </ul>
    </div>
  )
}

/** What Gravar records, once the Notas end: each marked film with its
 * Nota, so the step that ends is never an empty sheet (#1559). */
function Summary({ marks }: { marks: Marks }) {
  const films = marks.marked
  const given = films.filter((f) => marks.ratings[f.id] !== undefined).length
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-title-m">{SAGA_SHEET.endStep}</h3>
        <p role="status" className="text-body-m text-pretty text-fg-2">
          {SAGA_SHEET.ended(films.length, given)}
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {films.map((film) => (
          <li
            key={film.id}
            className="flex items-baseline justify-between gap-3 py-2"
          >
            <span className="min-w-0 text-body-m">{yearOf(film)}</span>
            <span className="shrink-0 text-caption text-fg-2 tabular-nums">
              {SAGA_SHEET.summaryRating(marks.ratings[film.id])}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Step 2: the marked films one at a time, each with the Escala de nota;
 * a Nota or "Pular" goes to the next, "Voltar um filme" to the one before
 * (#1559). After the last, the summary of what Gravar records. */
function RateStep({
  marks,
  at,
  onNext,
  onPrevious,
}: {
  marks: Marks
  at: number
  onNext: () => void
  onPrevious: () => void
}) {
  const films = marks.marked
  const film = films[at]
  const previous = at > 0 && (
    <Button variant="quiet" onClick={onPrevious}>
      {SAGA_SHEET.previous}
    </Button>
  )
  if (!film)
    return (
      <div className="flex flex-col items-start gap-3">
        <Summary marks={marks} />
        {previous}
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-title-m">{SAGA_SHEET.rateStep}</h3>
        <p className="text-body-m text-pretty text-fg-2">
          {SAGA_SHEET.rateLead}
        </p>
      </div>
      <div key={film.id} className="flex flex-col items-center gap-3">
        <p className="text-caption text-fg-2 tabular-nums">
          {SAGA_SHEET.position(at + 1, films.length)}
        </p>
        <FilmCover
          poster={film.poster ?? null}
          title={film.title}
          sizes="160px"
          load="eager"
          className="w-40"
        />
        <p className="text-center text-row-title text-balance">
          {yearOf(film)}
        </p>
        <div className="w-full">
          <RatingScale
            label={SAGA_SHEET.rating(yearOf(film))}
            showLabel={false}
            value={marks.ratings[film.id] ?? null}
            onRate={(n) => {
              marks.rate(film.id, n)
              onNext()
            }}
          />
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {previous}
          <Button variant="quiet" onClick={onNext}>
            {SAGA_SHEET.skip}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The sheet's foot: "Próximo" on step 1; "Gravar" (or "Gravar sem
 * notas") and the way back on step 2. */
function Foot({
  step,
  busy,
  marks,
  ended,
  onNext,
  onBack,
}: {
  step: 1 | 2
  busy: boolean
  marks: Marks
  ended: boolean
  onNext: () => void
  onBack: () => void
}) {
  if (step === 1)
    return (
      <Button size="lg" disabled={marks.marked.length === 0} onClick={onNext}>
        {SAGA_SHEET.next}
      </Button>
    )
  const given = marks.marked.some((f) => marks.ratings[f.id] !== undefined)
  const label = given ? SAGA_SHEET.save : SAGA_SHEET.saveBare
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="submit"
        size="lg"
        variant={ended || given ? 'primary' : 'secondary'}
        disabled={busy}
      >
        <BusyLabel busy={busy} label={label} pending={SAGA_SHEET.sending} />
      </Button>
      <Button variant="quiet" onClick={onBack} disabled={busy}>
        {SAGA_SHEET.back}
      </Button>
    </div>
  )
}

type SagaSheetProps = {
  saga: SagaChoice
  onClose: () => void
  /** Where Gravar posts. */
  guest?: boolean
  action: string
  /** Whose taste, when it is not hers. */
  name?: string
  saveFailed: boolean
  marks: Marks
}

/** The opened saga's sheet, its two steps in one form. */
function SagaSheet({
  saga,
  onClose,
  guest,
  action,
  name,
  saveFailed,
  marks,
}: SagaSheetProps) {
  const [step, setStep] = useState<1 | 2>(1)
  const [at, setAt] = useState(0)
  const ended = step === 2 && at >= marks.marked.length
  return (
    <ValidatedForm
      submit={guest ? linkSagaSubmit : ownerSagaSubmit}
      values={{
        saga: saga.id,
        filme: marks.marked.map((f) => f.id),
        ...Object.fromEntries(
          marks.marked.map((f) => [`nota-${f.id}`, marks.ratings[f.id]]),
        ),
      }}
      action={action}
      label={saga.label}
    >
      {(busy) => (
        <Sheet
          open
          onClose={onClose}
          title={saga.label}
          size="center"
          bridge
          footer={
            <Foot
              step={step}
              busy={busy}
              marks={marks}
              ended={ended}
              onNext={() => {
                setAt(0)
                setStep(2)
              }}
              onBack={() => setStep(1)}
            />
          }
        >
          {step === 1 ? (
            <SeenStep saga={saga} marks={marks} name={name} />
          ) : (
            <RateStep
              marks={marks}
              at={at}
              onNext={() => setAt(at + 1)}
              onPrevious={() => setAt(Math.max(0, at - 1))}
            />
          )}
          {marks.marked.length === 0 && step === 1 && (
            <div className="mt-4">
              <Alert>{SAGA_SHEET.nothing}</Alert>
            </div>
          )}
          {saveFailed && (
            <div className="mt-4">
              <Alert>{SAGA_SHEET.saveFailed}</Alert>
            </div>
          )}
        </Sheet>
      )}
    </ValidatedForm>
  )
}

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
        aria-label={SAGA_PICKER.open(saga.label, saga.films)}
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
        <span className="text-caption text-fg-2">
          {SAGA_PICKER.films(saga.films)}
        </span>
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
        label={SAGA_PICKER.search}
        hideLabel
        placeholder={SAGA_PICKER.searchPlaceholder}
        error={list.short ? SAGA_PICKER.short : undefined}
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
        {SAGA_PICKER.searchButton}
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
          {SAGA_PICKER.loading}
        </p>
      ) : shown === null ? (
        <Alert>{SAGA_PICKER.failed}</Alert>
      ) : shown.length === 0 && search ? (
        <p className="text-fg-2" role="status">
          {SAGA_PICKER.none(search.query)}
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
      {chosen.failed && <Alert>{SAGA_PICKER.failed}</Alert>}
      {search && (
        <button
          type="button"
          onClick={list.reset}
          className={buttonVariants({
            variant: 'link',
            className: 'self-start',
          })}
        >
          {SAGA_PICKER.famous}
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
    onSaved(SAGA_SHEET.saved(count, saga.label))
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
          {SAGA_PICKER.title}
        </h2>
        <p className="max-w-[60ch] text-pretty text-fg-2">
          {SAGA_PICKER.lead(name)}
        </p>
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
