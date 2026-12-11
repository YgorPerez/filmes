import { useState } from 'react'
import type { SagaChoice, SagaFilmRow } from '#/content/sagas'
import { Button } from './ds/button'
import { CHOSEN_PRESSED } from './ds/chosen'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Sheet } from './ds/sheet'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { BusyLabel } from './kit/busy-label'
import { RatingScale } from './rating-scale'
import { FilmCover } from './session-marks'
import { SAGA_SHEET as COPY } from './saga-sheet.copy'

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
export function useSagaMarks(
  saga: SagaChoice,
  onCount?: (count: number) => void,
) {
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
        aria-label={film.seen ? `${title}, ${COPY.already}` : title}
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
            {COPY.already}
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
        <h3 className="text-title-m">{COPY.seenStep(name)}</h3>
        <p className="text-body-m text-pretty text-fg-2">
          {COPY.seenLead(name)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p aria-live="polite" className="flex-1 text-body-m tabular-nums">
          {COPY.marked(count, total)}
        </p>
        <Button variant="quiet" onClick={() => marks.setAll(true)}>
          {COPY.all}
        </Button>
        <Button variant="quiet" onClick={() => marks.setAll(false)}>
          {COPY.none}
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
        <h3 className="text-title-m">{COPY.endStep}</h3>
        <p role="status" className="text-body-m text-pretty text-fg-2">
          {COPY.ended(films.length, given)}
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
              {COPY.summaryRating(marks.ratings[film.id])}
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
      {COPY.previous}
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
        <h3 className="text-title-m">{COPY.rateStep}</h3>
        <p className="text-body-m text-pretty text-fg-2">{COPY.rateLead}</p>
      </div>
      <div key={film.id} className="flex flex-col items-center gap-3">
        <p className="text-caption text-fg-2 tabular-nums">
          {COPY.position(at + 1, films.length)}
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
            label={COPY.rating(yearOf(film))}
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
            {COPY.skip}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The fields Gravar posts: the saga, each marked film and its Nota. */
function Fields({ saga, marks }: { saga: SagaChoice; marks: Marks }) {
  return (
    <>
      <input type="hidden" name="saga" value={saga.id} />
      {marks.marked.map((film) => (
        <input key={film.id} type="hidden" name="filme" value={film.id} />
      ))}
      {marks.marked.map((film) =>
        marks.ratings[film.id] === undefined ? null : (
          <input
            key={`nota-${film.id}`}
            type="hidden"
            name={`nota-${film.id}`}
            value={marks.ratings[film.id]}
          />
        ),
      )}
    </>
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
        {COPY.next}
      </Button>
    )
  const given = marks.marked.some((f) => marks.ratings[f.id] !== undefined)
  const label = given ? COPY.save : COPY.saveBare
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="submit"
        size="lg"
        variant={ended || given ? 'primary' : 'secondary'}
        disabled={busy}
      >
        <BusyLabel busy={busy} label={label} pending={COPY.sending} />
      </Button>
      <Button variant="quiet" onClick={onBack} disabled={busy}>
        {COPY.back}
      </Button>
    </div>
  )
}

type SagaSheetProps = {
  saga: SagaChoice
  onClose: () => void
  /** Where Gravar posts. */
  action: string
  /** Whose taste, when it is not hers. */
  name?: string
  saveFailed: boolean
  marks: Marks
}

/** The opened saga's sheet, its two steps in one form. */
export function SagaSheet({
  saga,
  onClose,
  action,
  name,
  saveFailed,
  marks,
}: SagaSheetProps) {
  const [step, setStep] = useState<1 | 2>(1)
  const [at, setAt] = useState(0)
  const ended = step === 2 && at >= marks.marked.length
  return (
    <PostForm action={action} label={saga.label}>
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
          <Fields saga={saga} marks={marks} />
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
              <Alert>{COPY.nothing}</Alert>
            </div>
          )}
          {saveFailed && (
            <div className="mt-4">
              <Alert>{COPY.saveFailed}</Alert>
            </div>
          )}
        </Sheet>
      )}
    </PostForm>
  )
}
