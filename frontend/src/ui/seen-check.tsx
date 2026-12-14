import { AppLink } from './ds/button'
import { useState } from 'react'
import type {
  SeenCheckFilm,
  SeenCheckSaga,
  SeenCheckPerson,
} from '@filmes/engine'
import { FilmCover } from './session-marks'
import { SEEN_CHECK, VOCE, gridTiles } from './seen-check-tiles'
import { CHOSEN_CHECKED } from './ds/chosen'
import { SAGA_FILM_FIELD } from '#/content/rating-form'
import { linkSeenCheckSubmit } from '#/content/taste-mutations'
import { buttonVariants } from './session-actions'
import { ValidatedForm } from './post-form'
import { Alert } from './ds/status'
import { InlineIcon } from './ds/icons'
import type { TitleKind } from './billboard-lines'
import { RatingScale } from './rating-scale'
import { BusyLabel } from './ds/busy-label'
import { Notice } from './ds/notice'

// Quem já viu? by saga (#1491): 2 or more of a Presente's films of one Saga
// are one cover in her grid, "Saga Trilogia do Cais: 4 filmes"; marked, the
// whole saga opens under the grid as a checked list, to uncheck what she
// didn't see. The checked films post as `saga-filme` beside the single
// ones, so "Pronto" records them together through `answerSeenCheck`; a
// saga's film needs no Nota, a single one does (#1542). Its own piece,
// beside the saga picker of #1490, so the two lists can become one.

const sagaAnchor = (person: string, saga: string) => `saga-${person}-${saga}`

/** The films of `saga` she has not seen yet: the ones a mark can post. */
const unseen = (saga: SeenCheckSaga) => saga.films.filter((f) => !f.seen)

/** The marked sagas and the films she unchecked in their lists. */
function useSagaMarks(sagas: ReadonlyArray<SeenCheckSaga>) {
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

type SagaMarks = ReturnType<typeof useSagaMarks>

/** The saga's one cover in the grid: the poster of its first film there,
 * a checkbox in the corner as on a film's tile; marked, a link under it
 * goes to its list under the grid. */
function SagaTile({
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
        <AppLink
          href={`#${sagaAnchor(person, saga.id)}`}
          className="inline-flex min-h-touch items-center px-2xs text-caption font-bold text-fg underline underline-offset-2"
        >
          {SEEN_CHECK.sagaTile(marks.checked(saga), unseen(saga).length)}
        </AppLink>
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
                name={film.seen ? undefined : SAGA_FILM_FIELD}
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
function MarkedSagas({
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

/** Where a marked film's Nota waits, under the grid: its tile links there. */
const ratingAnchor = (person: string, film: string) => `nota-${person}-${film}`

/** One film: a checkbox on its cover and the title under it, the whole
 * tile its label; marked, it takes the chosen look (`ds/chosen.ts`,
 * #1283, #1350) in a 2px velvet ring, and a link under it goes to her Nota
 * under the grid (`MarkedRatings`), saying the one she chose (#1291). The
 * checkbox is a velvet check badge in the poster's top right corner, and
 * a cover with no poster starts its written title below it (#1354): on
 * the top left it covered the title's first word. */
function FilmToggle({
  film,
  person,
  marked,
  rating,
  onToggle,
  dense,
}: {
  film: SeenCheckFilm
  person: string
  marked: boolean
  rating: string | undefined
  onToggle: (id: string, checked: boolean) => void
  dense: boolean
}) {
  return (
    <li className="flex min-w-0 flex-col gap-2xs">
      <label
        className={`group/tile flex min-w-0 cursor-pointer flex-col gap-2xs rounded-md border-2 border-transparent p-2xs ${CHOSEN_CHECKED}`}
      >
        <span className="relative">
          <FilmCover
            poster={film.poster}
            title={film.title}
            sizes={
              dense
                ? '(min-width: 560px) 96px, 30vw'
                : '(min-width: 560px) 120px, 45vw'
            }
            className="w-full [&_.cover-title]:pt-7"
          />
          <input
            type="checkbox"
            name="filme"
            value={film.id}
            onChange={(e) => onToggle(film.id, e.target.checked)}
            className="absolute top-xs right-xs size-5 accent-brand"
          />
        </span>
        {/* Two lines at most (#934), broken between syllables, never
         * mid-syllable (#1291): a long title never spills past its poster. */}
        <span className="line-clamp-2 min-w-0 text-caption text-fg-2 group-has-checked/tile:text-fg">
          {SEEN_CHECK.film(film.title, film.year)}
        </span>
      </label>
      {marked && (
        <AppLink
          href={`#${ratingAnchor(person, film.id)}`}
          className="inline-flex min-h-touch items-center px-2xs text-caption font-bold text-fg underline underline-offset-2"
        >
          {SEEN_CHECK.tileRating(rating)}
        </AppLink>
      )}
    </li>
  )
}

/** The marked films' Notas, after the grid: the shared Escala de nota
 * (#923), one per film, in the grid's order (#1226); a film goes with its
 * Nota only, so the scale has no "Sem nota" (#1542).
 * A tile is too narrow for ten 44px cells; each marked tile links to its
 * scale, and the scale tells the tile the Nota chosen (#1291). */
function MarkedRatings({
  films,
  person,
  onRate,
}: {
  films: ReadonlyArray<SeenCheckFilm>
  person: string
  onRate: (id: string, rating: string) => void
}) {
  if (films.length === 0) return null
  return (
    <div className="flex flex-col gap-lg">
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {SEEN_CHECK.ratingsLead}
      </p>
      {films.map((film) => (
        <div
          key={film.id}
          id={ratingAnchor(person, film.id)}
          className="scroll-mt-lg"
          onChange={(e) => {
            const input = e.target as HTMLInputElement
            onRate(film.id, input.value)
          }}
        >
          <RatingScale
            name={`nota-${film.id}`}
            label={SEEN_CHECK.rating(SEEN_CHECK.film(film.title, film.year))}
            ends={false}
          />
        </div>
      ))}
    </div>
  )
}

type PersonGridProps = {
  person: SeenCheckPerson
  action: string
  fields: Readonly<Record<string, string>>
  open: boolean
  kind: TitleKind
  /** A row of the link's "Se quiser", once her Votos are in (#1413). */
  row?: boolean
  /** The row's last Pronto failed. */
  failed?: boolean
}

/** Her grid on the link, a form to `action` with her slug and the link's
 * key (`fields`), folded under "Mostrar os filmes": the grid is 30
 * posters, dense (#967), and the swipe stays in view until she opens it.
 * Open when the last post failed. */
function PersonGrid({
  person,
  action,
  fields,
  open,
  kind,
  row = false,
  failed = false,
}: PersonGridProps) {
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const [ratings, setRatings] = useState<Readonly<Record<string, string>>>({})
  const sagaMarks = useSagaMarks(person.sagas)
  const count = person.films.length
  return (
    <details
      open={open}
      className={row ? 'group' : 'group border-t border-line'}
    >
      <summary
        className={
          row
            ? 'flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-fg transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden'
            : // Her own line is a link that folds (#1425), not a heading:
              // body weight, underlined, with the chevron.
              'flex min-h-touch cursor-pointer list-none items-center gap-xs self-start text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden'
        }
      >
        {row ? (
          <RowSummary count={count} kind={kind} />
        ) : (
          // The link's line says what a tap does, open or folded (#1291).
          <>
            <span className="group-open:hidden">
              {SEEN_CHECK.showOwn(count, kind)}
            </span>
            <span className="hidden group-open:inline">
              {SEEN_CHECK.hideOwn(count, kind)}
            </span>
            <InlineIcon
              name="chevron"
              className="size-[18px] shrink-0 text-fg-2 transition-[rotate] group-open:rotate-180 motion-reduce:transition-none"
            />
          </>
        )}
      </summary>
      {failed && (
        <div className="px-xl max-[480px]:px-lg">
          <Alert>{SEEN_CHECK.failed}</Alert>
        </div>
      )}
      <PersonForm
        person={person}
        action={action}
        fields={fields}
        kind={kind}
        dense
        row={row}
        marked={marked}
        sagaMarks={sagaMarks}
        ratings={ratings}
        onRate={(id, rating) => setRatings((was) => ({ ...was, [id]: rating }))}
        onToggle={(id, on) =>
          setMarked((was) => {
            const next = new Set(was)
            if (on) next.add(id)
            else next.delete(id)
            return next
          })
        }
      />
    </details>
  )
}

type PersonFormProps = {
  person: SeenCheckPerson
  action: string
  fields: Readonly<Record<string, string>>
  dense: boolean
  marked: ReadonlySet<string>
  /** The saga covers' marks (#1491). */
  sagaMarks: SagaMarks
  ratings: Readonly<Record<string, string>>
  onRate: (id: string, rating: string) => void
  onToggle: (id: string, checked: boolean) => void
  kind: TitleKind
  row?: boolean
}

/** "Marcar o que já vi (29 filmes)" over what a tap there does: the row
 * of "Se quiser" that opens her grid (#1413). */
function RowSummary({ count, kind }: { count: number; kind: TitleKind }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-title-s">
          {SEEN_CHECK.markOwn(count, kind)}
        </span>
        <span className="mt-0.5 block text-caption text-pretty text-fg-2">
          {SEEN_CHECK.lead([VOCE], kind)}
        </span>
      </span>
      <InlineIcon
        name="chevron"
        className="size-[18px] shrink-0 text-fg-2 transition-[rotate] group-open:rotate-180 motion-reduce:transition-none"
      />
    </>
  )
}

/** "N marcados · Pronto", stuck to the screen's foot while the grid
 * scrolls by (#1226): 30 posters put Pronto thousands of pixels down. On
 * the link, the Votar bar lets go of the foot while it is open; on the
 * Cartaz (not `dense`), above the phone's tabs. The bleed matches the box
 * around it. */
function SendBar({
  busy,
  marked,
  dense,
}: {
  busy: boolean
  marked: number
  dense: boolean
}) {
  return (
    <div
      data-seen-bar=""
      className={`sticky z-20 flex flex-wrap items-center justify-between gap-sm border-t border-line bg-raised pt-sm ${
        dense
          ? 'bottom-0 -mx-xl px-xl pb-tab-safe max-[480px]:-mx-lg max-[480px]:px-lg'
          : 'bottom-tab-room -mx-lg px-lg pb-sm min-[900px]:bottom-0'
      }`}
    >
      <span
        aria-live="polite"
        className="text-caption font-bold text-fg tabular-nums"
      >
        <BusyLabel
          busy={busy}
          label={SEEN_CHECK.marked(marked)}
          pending={SEEN_CHECK.sending}
        />
      </span>
      {/* Off until a film is marked (#1425): at "Nenhum marcado" there is
          nothing to send, and the velvet fill is for the one action. */}
      <button
        type="submit"
        disabled={busy || marked === 0}
        className={buttonVariants()}
      >
        {SEEN_CHECK.send}
      </button>
    </div>
  )
}

/** The grid's form: the marks, their Notas and "Pronto". */
function PersonForm({
  person,
  action,
  fields,
  marked,
  sagaMarks,
  ratings,
  onRate,
  onToggle,
  kind,
  dense,
  row = false,
}: PersonFormProps) {
  return (
    <ValidatedForm
      submit={linkSeenCheckSubmit}
      values={{ ...fields, presente: person.person }}
      action={action}
      label={SEEN_CHECK.legend(person.name, kind)}
      className={`flex flex-col gap-md pt-sm pb-xs ${row ? 'px-xl max-[480px]:px-lg' : ''}`}
    >
      {(busy) => (
        <>
          <fieldset>
            <legend className="sr-only">
              {SEEN_CHECK.legend(person.name, kind)}
            </legend>
            {/* Two columns on a phone (#934), five from 560px; on the
                link, where she scrolls 30 films on a phone, three and six
                (#967). */}
            <ul
              className={
                dense
                  ? 'grid grid-cols-3 gap-xs min-[560px]:grid-cols-6'
                  : 'grid grid-cols-2 gap-sm min-[560px]:grid-cols-5'
              }
            >
              {gridTiles(person.films, person.sagas).map((tile) =>
                tile.kind === 'saga' ? (
                  <SagaTile
                    key={tile.saga.id}
                    saga={tile.saga}
                    cover={tile.cover}
                    person={person.person}
                    marks={sagaMarks}
                    dense={dense}
                  />
                ) : (
                  <FilmToggle
                    key={tile.film.id}
                    film={tile.film}
                    person={person.person}
                    marked={marked.has(tile.film.id)}
                    rating={ratings[tile.film.id]}
                    onToggle={onToggle}
                    dense={dense}
                  />
                ),
              )}
            </ul>
          </fieldset>
          <MarkedSagas
            sagas={person.sagas}
            person={person.person}
            marks={sagaMarks}
          />
          <MarkedRatings
            films={person.films.filter((f) => marked.has(f.id))}
            person={person.person}
            onRate={onRate}
          />
          <SendBar
            busy={busy}
            marked={
              [...marked].filter((id) => (ratings[id] ?? '') !== '').length +
              sagaMarks.count
            }
            dense={dense}
          />
        </>
      )}
    </ValidatedForm>
  )
}

/** Quem já viu? (#543) on the Link da Sessão: for her, with few Notas,
 * the films most likely to reach the Session's list as a poster grid,
 * one tap per film and its Nota, without which it does not go (#1542);
 * a saga is marked whole, its Nota optional (#1491); "Pronto" posts the marks with
 * the link (`fields`) to `/participar/vistos`, which records them and
 * redoes the Session keeping the Mantidos. Nothing when she has no films
 * to mark. The Cartaz has no grid (#1509). */
function OwnSeenCheck({
  person,
  fields,
  failed,
}: {
  person: SeenCheckPerson | null
  fields: Readonly<Record<string, string>>
  failed: boolean
}) {
  if (!person || person.films.length === 0) return null
  return (
    <section
      aria-labelledby="quem-ja-viu"
      className="flex flex-col gap-lg rounded-md border border-line bg-raised p-xl max-[480px]:p-lg"
    >
      <h2 id="quem-ja-viu" className="text-title-m">
        {SEEN_CHECK.title}
      </h2>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {SEEN_CHECK.lead([VOCE], 'film')}
      </p>
      {failed && <Alert>{SEEN_CHECK.failed}</Alert>}
      <PersonGrid
        person={person}
        action="/participar/vistos"
        fields={fields}
        open={failed}
        kind="film"
      />
    </section>
  )
}

/** Quem já viu? on the Link da Sessão (#543): her own grid, posted with
 * the link to `/participar/vistos`; once she pressed Pronto (`answered`
 * `feito`), only what happened: how many of her films left the list. */
export function LinkSeenCheck({
  person,
  link,
  answered,
  left,
  row = false,
}: {
  person: SeenCheckPerson | null
  link: { sessao: string; chave: string }
  answered?: 'feito' | 'erro'
  /** How many films she marked were on the list and left it (#1226). */
  left?: number
  /** Once her Votos are in: a row of "Se quiser", not a card over the
   * films (#1413). */
  row?: boolean
}) {
  if (answered === 'feito')
    return <Notice tone="ok">{SEEN_CHECK.done(left)}</Notice>
  if (row)
    return person && person.films.length > 0 ? (
      <PersonGrid
        person={person}
        action="/participar/vistos"
        fields={link}
        open={answered === 'erro'}
        failed={answered === 'erro'}
        kind="film"
        row
      />
    ) : null
  return (
    <OwnSeenCheck person={person} fields={link} failed={answered === 'erro'} />
  )
}
