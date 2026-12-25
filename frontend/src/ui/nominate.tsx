import type { FoundTitle } from '#/platform/people'
import { Input } from './shadcn/input'
import { Checkbox } from './shadcn/checkbox'
import { SessionButton } from './session-button'
import { AppLink, BusyLabel, PendingLine } from './ds/button'
import {
  nominateSubmit,
  readNominateSearch,
  pairwiseAnswerSubmit,
} from '#/content/session-link'
import type {
  SeenCheckFilm,
  SeenCheckSaga,
  SeenCheckPerson,
} from '@filmes/engine'
import {
  useState,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  type RefObject,
} from 'react'
import {
  NOMINATE_POST,
  YOUR_NOMINATION,
  type LinkNominateReply,
} from '#/content/catalog-search'
import { readNominateCheck, readOwnerNominateCheck } from '#/content/sessions'
import type { SearchAnswer } from '#/platform/people'
import { buttonVariants } from './session-actions'
import {
  useLiveSearch,
  CATALOG_SEARCH,
  filmItem,
  foundTitle,
  type SearchAnswer as NominateResultsSearchAnswer,
  searchTitles,
  type SearchAnswer as SessionNominateSearchAnswer,
} from './film-search'
import { useSearchCovers } from './search-covers'
import { Alert, Notice } from './ds/notice'
import { ScreenBackLink } from './ds/screen-back-link'
import { PAGE_TITLE } from './ds/page-title'
import {
  NOMINATE,
  SEEN_CHECK,
  VOCE,
  gridTiles,
  nominationReply,
  postNominate,
  type SendNominate,
} from './gallery-query'
import { SEARCH_LENS, CHOSEN_CHECKED } from './ds/button-class'
import { InlineIcon } from './ds/icons'
import { SearchResultRow } from './catalog-combobox'
import { SearchingRows } from './ds/searching'
import { SessionCover } from './session-frame'
import { SAGA_FILM_FIELD, type NominateAnswer } from '#/content/gallery-search'
import { linkSeenCheckSubmit } from '#/content/people-mutations'
import { ValidatedForm } from './post-form'
import type { TitleKind } from './billboard-lines'
import { StarScale } from './ds/star-scale'
import { Sheet } from './ds/sheet'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { OPENING } from '@filmes/finder/page-shape'
import type { PairFilm, PairwisePage } from '#/platform/session-votes'
import { GroupPickQuestion } from './new-session'
import { GROUP_PICK, PAIRWISE } from './request-summary'

// The films of an Indicação's search (#1077), the same on the Cartaz's sheet and on the Link da Sessão: the
// Catálogo's result row (#924), and on each film that would not enter, why ("Não entra: Veto de Iara a terror"), from
// the engine's check, before anyone taps Indicar. The Indicar itself is the screen's: a button that posts in the
// background.

/** The Indicação's search field, on the sheet and on the link's page: the
 * label above, the lens and an example inside (#1458). */
function NominateField({
  className = '',
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  ref?: Ref<HTMLInputElement>
}) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="text-control-s">{NOMINATE.label}</span>
      <span className="relative flex">
        <InlineIcon name="search" className={SEARCH_LENS} />
        <Input
          type="search"
          lens
          autoComplete="off"
          placeholder={CATALOG_SEARCH.placeholder}
          {...input}
        />
      </span>
    </label>
  )
}

/** Film → why it would not enter; a film that would is not in it. */
type NominateRefusals = Readonly<Record<string, string>>

/** Asks the engine which of `films` would not enter. */
type CheckNominations = (films: readonly string[]) => Promise<NominateRefusals>

/** The ids of the films `answer` found, as one key. */
const filmsOf = (answer: NominateResultsSearchAnswer | null) =>
  answer && 'found' in answer
    ? answer.found.films.map((film) => film.id).join(' ')
    : ''

/** The films the check marked so far, and `hear`, for each answer of the
 * search as it lands (`useLiveSearch`'s `onLand`): each search is checked
 * once, after its films show, so the results never wait on it. The first
 * answer is the page's, checked on the server (`initial`). */
function useNominationCheck(
  check: CheckNominations | undefined,
  /** What the page already checked of its first answer on the server. */
  initial?: NominateRefusals,
): {
  refusals: NominateRefusals
  hear: (answer: NominateResultsSearchAnswer | null) => void
} {
  const [refusals, setRefusals] = useState<Record<string, string>>(() => ({
    ...initial,
  }))
  const checked = useRef(new Set<string>())
  const hear = (answer: NominateResultsSearchAnswer | null) => {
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
function NominateButton({
  film,
  busy,
  wontEnter,
  onNominate,
}: {
  film: FoundTitle
  busy: string | null
  wontEnter: boolean
  onNominate: (film: FoundTitle) => void
}) {
  return (
    <SessionButton
      type="button"
      aria-label={NOMINATE.buttonName(foundTitle(film).title, wontEnter)}
      disabled={busy !== null || wontEnter}
      onClick={() => onNominate(film)}
      variant="commit"
    >
      <BusyLabel
        busy={busy === film.id}
        label={
          busy === film.id ? NOMINATE.sending : NOMINATE.buttonLabel(wontEnter)
        }
        pending={NOMINATE.sending}
      />
    </SessionButton>
  )
}

/** Her own Indicação, already in: its button says so, off (#1298,
 * #1357), where the others' Indicar stands. */
function YoursButton() {
  return (
    <SessionButton type="button" disabled variant="commit">
      {NOMINATE.yours}
    </SessionButton>
  )
}

/** The films that would enter first, the refused after, each part in
 * the search's order (#1238): the first row is one she can tap. */
const enteringFirst = (
  films: readonly FoundTitle[],
  refusals: NominateRefusals,
) => [
  ...films.filter((f) => refusals[f.id] === undefined),
  ...films.filter((f) => refusals[f.id] !== undefined),
]

/** The search's films, each with its Indicar (`action`, told whether the
 * check refused the film); the one she nominated says "Indicado por
 * você", off. */
function NominateResults({
  answer,
  refusals,
  action,
}: {
  answer: NominateResultsSearchAnswer
  refusals: NominateRefusals
  action: (film: FoundTitle, refused: boolean) => ReactNode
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
            className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 last:border-b-0"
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

// The Indicação of the Link da Sessão (#506): a Presente searches the Catálogo and puts one film forward. The films that would not
// enter say why before anyone taps (#1077), in the same rows as the Cartaz's sheet (`nominate-results.tsx`); the search
// runs as she types and a refusal answers on the page, without a reload.

/** The link the page posts with. */
interface NominateLink {
  readonly session: string
  readonly token: string
  readonly person: string
}

/** Why the film did not enter, as the engine said it. */
function NominateRefusal({ reason }: { reason: string }) {
  return <Alert>{NOMINATE.refused(reason)}</Alert>
}

/** The invitation on the link's film list: a question, then the way in;
 * once her Indicação is in (`yours`, its title), what another one does
 * (#1298). */
export function NominateInvite({
  href,
  yours,
}: {
  href: string
  yours?: string
}) {
  return (
    <section className="flex flex-col gap-2">
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {yours === undefined
          ? NOMINATE.inviteLead
          : NOMINATE.invitedLead(yours)}
      </p>
      <AppLink
        href={href}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {yours === undefined ? NOMINATE.invite : NOMINATE.inviteAgain}
      </AppLink>
    </section>
  )
}

/** What the page's script sends: the link's fields and the film. */
type SendLinkNominate = (form: FormData) => Promise<LinkNominateReply>

/** The app's: the form to `NOMINATE_POST`, asking for JSON back. */
const postLinkNominate: SendLinkNominate = (form) =>
  nominateSubmit(NOMINATE_POST, form)
    .then((result) => ('value' in result ? result.value : null))
    .catch(() => null)
    .then((reply) => reply ?? { error: true })

type LiveNominateProps = {
  link: NominateLink
  query: string
  answer: SearchAnswer | null
  refusals: NominateRefusals | undefined
  search: (text: string) => Promise<SearchAnswer | null>
  check: CheckNominations
  send: SendLinkNominate
  go: (href: string) => void
}

/** The search (#1077): it runs as she types, the films
 * are marked with why they would not enter, and Indicar posts in the
 * background: a refusal stays on the page, the film that went in goes to
 * the film list. */
function LiveNominate({
  link,
  query,
  answer,
  refusals,
  search,
  check,
  send,
  go,
}: LiveNominateProps) {
  const { refusals: marks, hear } = useNominationCheck(check, refusals)
  const live = useLiveSearch(true, query, answer, search, hear)
  const [busy, setBusy] = useState<string | null>(null)
  const [reply, setReply] = useState<string | null>(null)
  // What she typed before the page hydrated is in the field but not in the
  // state: it is searched as if typed now.
  const field = useRef<HTMLInputElement>(null)
  const adopt = useEffectEvent(() => {
    const typed = field.current?.value
    if (typed !== undefined && typed !== live.query) live.setQuery(typed)
  })
  useEffect(() => adopt(), [])

  const nominate = async (film: FoundTitle) => {
    const form = new FormData()
    form.append('sessao', link.session)
    form.append('chave', link.token)
    form.append('presente', link.person)
    form.append('filme', film.id)
    setBusy(film.id)
    setReply(null)
    const sent = await send(form)
    if ('next' in sent) {
      go(sent.next)
      return
    }
    setBusy(null)
    setReply(
      'refused' in sent ? NOMINATE.refused(sent.refused) : NOMINATE.failed,
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <NominateField
        ref={field}
        value={live.query}
        onChange={(event) => live.setQuery(event.target.value)}
      />
      {reply !== null && <Alert>{reply}</Alert>}
      <LiveNominationResults
        answer={live.answer}
        searching={live.searching}
        refusals={marks}
        busy={busy}
        nominate={nominate}
      />
    </div>
  )
}

function LiveNominationResults({
  answer,
  searching,
  refusals,
  busy,
  nominate,
}: {
  answer: NominateResultsSearchAnswer | null
  searching: boolean
  refusals: NominateRefusals
  busy: string | null
  nominate: (film: FoundTitle) => void
}) {
  return (
    <div aria-live="polite" className="flex flex-col gap-2">
      {searching && <SearchingRows />}
      {answer && !searching && (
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
  )
}

/** The app's way to the film list once the film went in. */
const goTo = (href: string) => window.location.assign(href)

type NominatePageProps = {
  link: NominateLink
  query: string
  answer: SearchAnswer | null
  /** What the check said of `answer`'s films, on the server. */
  refusals?: NominateRefusals
  /** The film of her Indicação, already on the list: its row says so
   * whatever the check of a search said (#1357). */
  yours?: string | null
  /** The engine's reason for the last film, when it did not enter. */
  refusal: string | null
  failed: boolean
  back: string
  search?: (text: string) => Promise<SearchAnswer | null>
  check?: CheckNominations
  send?: SendLinkNominate
  go?: (href: string) => void
}

/** The page: the search, its films, and what the last nomination said.
 * `search`, `check`, `send` and `go` are the app's unless a story or a
 * test gives its own. */
export function NominatePage({
  link,
  query,
  answer,
  refusals: checked,
  yours = null,
  refusal,
  failed,
  back,
  search,
  check,
  send = postLinkNominate,
  go = goTo,
}: NominatePageProps) {
  const [apps] = useState(() => linkCalls(link))
  const refusals =
    yours === null ? checked : { ...checked, [yours]: YOUR_NOMINATION }
  return (
    <section aria-labelledby="indicar" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <ScreenBackLink back={{ href: back, label: PAIRWISE.back }} />
        <h1 id="indicar" className={PAGE_TITLE}>
          {NOMINATE.title}
        </h1>
      </div>
      <p className="max-w-[60ch] text-pretty text-fg-2">{NOMINATE.lead}</p>
      {refusal !== null && <NominateRefusal reason={refusal} />}
      {failed && <Alert>{NOMINATE.failed}</Alert>}
      <LiveNominate
        link={link}
        query={query}
        answer={answer}
        refusals={refusals}
        search={search ?? apps.search}
        check={check ?? apps.check}
        send={send}
        go={go}
      />
    </section>
  )
}

/** The app's search and check for the link. */
const linkCalls = (link: NominateLink) => {
  const fields = {
    sessao: link.session,
    chave: link.token,
    presente: link.person,
  }
  return {
    search: (text: string) =>
      readNominateSearch({ data: { ...fields, buscar: text } }),
    check: ((films) =>
      readNominateCheck({
        data: { ...fields, filmes: [...films] },
      })) satisfies CheckNominations,
  }
}

// Quem já viu? by saga (#1491): 2 or more of a Presente's films of one Saga are one cover in her grid, "Saga Trilogia
// do Cais: 4 filmes"; marked, the whole saga opens under the grid as a checked list, to uncheck what she didn't see.
// The checked films post as `saga-filme` beside the single ones, so "Pronto" records them together through
// `answerSeenCheck`; a saga's film needs no Nota, a single one does (#1542). Its own piece, beside the saga picker of
// #1490, so the two lists can become one.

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
    <li className="flex min-w-0 flex-col gap-1">
      <label
        className={`group/tile flex min-w-0 cursor-pointer flex-col gap-1 rounded-md border-2 border-transparent p-1 ${CHOSEN_CHECKED}`}
      >
        <span className="relative">
          <SessionCover
            poster={cover.poster}
            title={saga.label}
            sizes={
              dense
                ? '(min-width: 560px) 96px, 30vw'
                : '(min-width: 560px) 120px, 45vw'
            }
            className="w-full [&_.cover-title]:pt-7"
          />
          <Checkbox
            aria-label={name}
            checked={marks.marked.has(saga.id)}
            onCheckedChange={(on) => marks.toggle(saga.id, on)}
            className="absolute top-1.5 right-1.5"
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
          className="inline-flex min-h-control items-center px-1 text-caption font-bold text-fg underline underline-offset-2"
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
    <fieldset id={sagaAnchor(person, saga.id)} className="scroll-mt-3">
      <legend className="mb-1.5 text-pretty text-fg">
        {SEEN_CHECK.sagaLead(saga.label)}
      </legend>
      <ul className="flex flex-col">
        {saga.films.map((film) => (
          <li key={film.id}>
            <label className="flex min-h-control cursor-pointer items-center gap-2">
              <Checkbox
                name={film.seen ? undefined : SAGA_FILM_FIELD}
                value={film.id}
                checked={film.seen || !marks.off.has(film.id)}
                disabled={film.seen}
                onCheckedChange={(on) => marks.toggleFilm(film.id, on)}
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
    <div className="flex flex-col gap-3">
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
    <li className="flex min-w-0 flex-col gap-1">
      <label
        className={`group/tile flex min-w-0 cursor-pointer flex-col gap-1 rounded-md border-2 border-transparent p-1 ${CHOSEN_CHECKED}`}
      >
        <span className="relative">
          <SessionCover
            poster={film.poster}
            title={film.title}
            sizes={
              dense
                ? '(min-width: 560px) 96px, 30vw'
                : '(min-width: 560px) 120px, 45vw'
            }
            className="w-full [&_.cover-title]:pt-7"
          />
          <Checkbox
            name="filme"
            value={film.id}
            checked={marked}
            onCheckedChange={(on) => onToggle(film.id, on)}
            className="absolute top-1.5 right-1.5"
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
          className="inline-flex min-h-control items-center px-1 text-caption font-bold text-fg underline underline-offset-2"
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
 * A tile is too narrow for the stars; each marked tile links to its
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
    <div className="flex flex-col gap-3">
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {SEEN_CHECK.ratingsLead}
      </p>
      {films.map((film) => (
        <div
          key={film.id}
          id={ratingAnchor(person, film.id)}
          className="scroll-mt-3"
          onChange={(e) => {
            const input = e.target as HTMLInputElement
            onRate(film.id, input.value)
          }}
        >
          <StarScale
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
      <PersonSummary row={row} count={count} kind={kind} />
      {failed && (
        <div className="px-3.5 max-[480px]:px-3">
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

function PersonSummary({
  row,
  count,
  kind,
}: Pick<PersonGridProps, 'row' | 'kind'> & { count: number }) {
  return (
    <summary
      className={
        row
          ? 'flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-fg transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden'
          : // Her own line is a link that folds (#1425), not a heading:
            // body weight, underlined, with the chevron.
            'flex min-h-control cursor-pointer list-none items-center gap-1.5 self-start text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden'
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
      className={`sticky z-20 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-raised pt-2 ${
        dense
          ? 'bottom-0 -mx-3.5 px-3.5 pb-sheet-foot max-[480px]:-mx-3 max-[480px]:px-3'
          : 'bottom-tab-room -mx-3 px-3 pb-2 min-[900px]:bottom-0'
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
      <SessionButton type="submit" disabled={busy || marked === 0}>
        {SEEN_CHECK.send}
      </SessionButton>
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
      className={`flex flex-col gap-2.5 pt-2 pb-1.5 ${row ? 'px-3.5 max-[480px]:px-3' : ''}`}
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
                  ? 'grid grid-cols-3 gap-1.5 min-[560px]:grid-cols-6'
                  : 'grid grid-cols-2 gap-2 min-[560px]:grid-cols-5'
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
 * to mark. The Cartaz has no grid (#1509). While her films are on the way
 * (`waiting`) the card keeps its height, so Votar, under it, does not move
 * from under her finger as they arrive (#3374). */
function OwnSeenCheck({
  person,
  fields,
  failed,
  waiting,
}: {
  person: SeenCheckPerson | null
  fields: Readonly<Record<string, string>>
  failed: boolean
  waiting: boolean
}) {
  const films = person && person.films.length > 0 ? person : null
  if (!films && !waiting) return null
  return (
    <section
      aria-labelledby="quem-ja-viu"
      className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4 max-[480px]:p-3"
    >
      <h2 id="quem-ja-viu" className="text-title-m">
        {SEEN_CHECK.title}
      </h2>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {SEEN_CHECK.lead([VOCE], 'film')}
      </p>
      {failed && <Alert>{SEEN_CHECK.failed}</Alert>}
      {films ? (
        <PersonGrid
          person={films}
          action="/participar/vistos"
          fields={fields}
          open={failed}
          kind="film"
        />
      ) : (
        <div className="border-t border-line">
          <div className="flex min-h-control items-center">
            <PendingLine label={SEEN_CHECK.loading} width="10rem" />
          </div>
        </div>
      )}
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
  waiting = false,
}: {
  person: SeenCheckPerson | null
  link: { sessao: string; chave: string }
  answered?: 'feito' | 'erro'
  /** How many films she marked were on the list and left it (#1226). */
  left?: number
  /** Once her Votos are in: a row of "Se quiser", not a card over the
   * films (#1413). */
  row?: boolean
  /** Her films are on the way: the card holds its place. */
  waiting?: boolean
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
    <OwnSeenCheck
      person={person}
      fields={link}
      failed={answered === 'erro'}
      waiting={waiting}
    />
  )
}

// The Dono's Indicação on her Cartaz (#935): a sheet over the page with
// the Catálogo search that runs as she types (the app's, #235), the films
// marked with why they would not enter (#1077), and "Indicar" on each.
// It posts as her, as the Galeria's poster menu does (#567); the engine's refusal stays in the sheet, and the film that
// went in closes it with the reply (`onDone`).

type NominateSheetProps = {
  session: string
  onClose: () => void
  onDone: (reply: string) => void
  send?: SendNominate
  search?: (text: string) => Promise<SessionNominateSearchAnswer | null>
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
  search = searchTitles,
  check,
}: NominateSheetProps) {
  const field = useRef<HTMLInputElement | null>(null)
  const { refusals, query, setQuery, answer, searching } = useOwnerSearch(
    session,
    check,
    search,
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)

  const nominate = async (film: FoundTitle) => {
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
      // Sized to what it holds (#1458): the field alone at first, growing
      // with the films found, up to the sheet's 85%.
      initialFocus={field}
    >
      <div className="flex flex-col gap-3">
        <p className="text-pretty text-fg-2">{NOMINATE.lead}</p>
        <NominateField
          ref={field}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {refused !== null && <Alert>{refused}</Alert>}
        <LiveNominationResults
          answer={answer}
          searching={searching}
          refusals={refusals}
          busy={busy}
          nominate={nominate}
        />
      </div>
    </Sheet>
  )
}

function useOwnerSearch(
  session: NominateSheetProps['session'],
  check: NominateSheetProps['check'],
  search: NonNullable<NominateSheetProps['search']>,
) {
  const [checkFilms] = useState(() => check ?? ownerCheck(session))
  const { refusals, hear } = useNominationCheck(checkFilms)
  const { query, setQuery, answer, searching } = useLiveSearch(
    true,
    '',
    null,
    search,
    hear,
  )
  return { refusals, query, setQuery, answer, searching }
}

/** The link's address, carried by the answer's form. */
export type PairwiseLink = { session: string; token: string; person: string }

/** One of the pair: its cover and, under it, the title and year; a tap on
 * either chooses it. The poster is decorative, so the button's name is the
 * title. */
function Choice({
  film,
  busy,
  chosen,
  onChoose,
}: {
  film: PairFilm
  busy: boolean
  /** This one was tapped and its answer is on the way (#1084): it stays
   * lit while the other fades. */
  chosen: boolean
  onChoose: () => void
}) {
  return (
    <button
      type="submit"
      name="escolha"
      value={film.id}
      disabled={busy}
      onClick={onChoose}
      data-chosen={busy && chosen ? '' : undefined}
      className="flex min-h-[64px] cursor-pointer flex-col items-stretch gap-2 rounded-md border border-line bg-raised p-2 text-left text-control-m text-fg hover:border-fg active:border-fg disabled:cursor-default disabled:opacity-60 data-[chosen]:border-2 data-[chosen]:border-fg data-[chosen]:opacity-100"
    >
      <SessionCover
        poster={film.poster}
        title={film.title}
        sizes="(min-width: 560px) 210px, 45vw"
        load="eager"
        className="w-full"
      />
      <span className="text-balance">
        {PAIRWISE.film(film.title, film.year)}
      </span>
    </button>
  )
}

/** `/participar/perguntas`: the groups to pick first, when she has them
 * (`GroupPickQuestion`, #415); then one pair at a time, posted to
 * `/participar/perguntas/enviar`; the next pair comes without a reload
 * (#240). After each answer the focus goes to the question's count, which a
 * screen reader hears; once she is done, to the thanks. `page` is null when
 * the engine could not ask; `failed` says the last answer was not kept. */
export function PairwiseQuestion(props: PairwiseProps) {
  const groups = props.page?.groups
  return groups ? (
    <GroupPickQuestion
      groups={groups}
      link={props.link}
      failed={props.failed}
      back={props.back}
      owner={props.owner}
      dona={props.dona}
    />
  ) : (
    <PairQuestion {...props} />
  )
}

type PairwiseProps = {
  page: PairwisePage | null
  link: PairwiseLink
  failed?: boolean
  back: string
  /** Who opened the Session: she decides whether the answers become
   * taste. */
  owner?: string | null
  /** She is a Dona: she decides herself whether her answers become taste,
   * so the page names no one else (#1214). */
  dona?: boolean
  /** Her Escolha de grupo was just kept (#1099). */
  kept?: boolean
}

/** No question left: thanks after the answers, or none to answer. */
function PairsDone({
  done,
  owner,
  dona,
  back,
  heading,
  kept,
}: {
  done: boolean
  owner: string | null
  dona: boolean
  back: string
  heading: RefObject<HTMLHeadingElement | null>
  kept: boolean
}) {
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-3">
      <h1 id="pergunta" ref={heading} tabIndex={-1} className={PAGE_TITLE}>
        {done ? PAIRWISE.doneTitle : PAIRWISE.noneTitle}
      </h1>
      {kept && <Notice tone="ok">{GROUP_PICK.kept}</Notice>}
      <p role="status" className="max-w-[60ch] text-pretty text-fg-2">
        {done ? PAIRWISE.done(owner, dona) : PAIRWISE.none}
      </p>
      <AppLink
        href={back}
        className={buttonVariants({ className: 'self-start' })}
      >
        {PAIRWISE.back}
      </AppLink>
    </section>
  )
}

/** The pair on the screen: where she is, the two films and Não vi. */
function PairFields({
  page,
  pair,
  busy,
  progress,
}: {
  page: PairwisePage
  pair: readonly [PairFilm, PairFilm]
  busy: boolean
  progress: RefObject<HTMLParagraphElement | null>
}) {
  // Which film she tapped: one form per pair, so it starts empty.
  const [chosen, setChosen] = useState<string | null>(null)
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-2 text-caption text-fg-2">
        <p
          ref={progress}
          tabIndex={-1}
          aria-live="polite"
          className="font-bold text-fg tabular-nums"
        >
          {PAIRWISE.progress(page.answered + 1, page.total)}
        </p>
        <p>
          <BusyLabel
            busy={busy}
            label={PAIRWISE.canStop}
            pending={PAIRWISE.saving}
          />
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2.5 min-[560px]:max-w-[440px]">
        {pair.map((film) => (
          <Choice
            key={film.id}
            film={film}
            busy={busy}
            chosen={chosen === film.id}
            onChoose={() => setChosen(film.id)}
          />
        ))}
      </div>
      <SessionButton
        type="submit"
        name="escolha"
        value=""
        disabled={busy}
        variant="option"
        className="self-start"
      >
        {PAIRWISE.skip}
      </SessionButton>
    </>
  )
}

/** After an answer, not when the page opens, the focus goes to where she
 * is, or to the thanks once no pair is left. */
function useAnswerFocus(answered: number, pair: PairwisePage['pair']) {
  const progress = useRef<HTMLParagraphElement>(null)
  const thanks = useRef<HTMLHeadingElement>(null)
  const first = useRef(answered)
  useEffect(() => {
    if (answered === first.current) return
    if (pair) progress.current?.focus()
    else thanks.current?.focus()
  }, [answered, pair])
  return { progress, thanks }
}

function PairQuestion({
  page,
  link,
  failed = false,
  back,
  owner = null,
  dona = false,
  kept = false,
}: PairwiseProps) {
  const pair = page?.pair ?? null
  const { progress, thanks } = useAnswerFocus(page?.answered ?? 0, pair)
  if (page !== null && pair === null)
    return (
      <PairsDone
        done={page.answered > 0}
        owner={owner}
        dona={dona}
        back={back}
        heading={thanks}
        kept={kept}
      />
    )
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <ScreenBackLink back={{ href: back, label: PAIRWISE.back }} />
        <h1 id="pergunta" className={PAGE_TITLE}>
          {PAIRWISE.title}
        </h1>
      </div>
      {page === null || pair === null ? (
        <Alert>{PAIRWISE.unavailable}</Alert>
      ) : (
        <>
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {PAIRWISE.lead(owner, dona)}
          </p>
          {kept && <Notice tone="ok">{GROUP_PICK.kept}</Notice>}
          {failed && <Alert>{PAIRWISE.failed}</Alert>}
          {/* One form per pair (#1037): the next pair never inherits the
              last one's post. */}
          <PairForm link={link} page={page} pair={pair} progress={progress} />
        </>
      )}
    </section>
  )
}

function PairForm({
  link,
  page,
  pair,
  progress,
}: {
  link: PairwiseLink
  page: PairwisePage
  pair: readonly [PairFilm, PairFilm]
  progress: RefObject<HTMLParagraphElement | null>
}) {
  return (
    <ValidatedForm
      submit={pairwiseAnswerSubmit}
      values={{
        sessao: link.session,
        chave: link.token,
        presente: link.person,
        a: pair[0].id,
        b: pair[1].id,
      }}
      key={`${pair[0].id}-${pair[1].id}`}
      action="/participar/perguntas/enviar"
      label={PAIRWISE.title}
      className="flex flex-col gap-2.5"
    >
      {(busy) => (
        <PairFields page={page} pair={pair} busy={busy} progress={progress} />
      )}
    </ValidatedForm>
  )
}

/** `/participar/perguntas` while its pair comes (#1413): the progress
 * line, the two posters and the two buttons where they will land, so the
 * first question after the Escolha de grupo never opens on a blank page.
 * The reader hears it once, in the hidden line. */
export function PairwiseSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <p role="status" className="sr-only">
        {OPENING}
      </p>
      <SkeletonText width="45%" className="text-display" />
      <SkeletonText width="30%" className="text-caption" />
      <div className="grid grid-cols-2 gap-2.5 min-[560px]:max-w-[440px]">
        <Skeleton shape="md" className="aspect-[2/3]" />
        <Skeleton shape="md" className="aspect-[2/3]" />
      </div>
      <div className="flex flex-wrap gap-2.5">
        <Skeleton shape="md" className="h-11 w-32" />
        <Skeleton shape="md" className="h-11 w-32" />
      </div>
    </div>
  )
}
