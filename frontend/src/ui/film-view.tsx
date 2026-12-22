import { filmVersion } from '@filmes/finder/edits'
import type {
  BillboardLine,
  BillboardPerson,
  BillboardPrediction,
  FilmPageViewer,
  FilmPage,
  RelatedFilm,
  NameFilm,
  NamePage,
  NamePerson,
  NamePageViewer,
  NameRole,
  FavoritedBy,
  ListWithFilm,
  FriendWatched,
  PredictionBreakdown,
} from '@filmes/engine'
import { lineLink, type LineLink } from '@filmes/engine/line-link'
import {
  useSyncExternalStore,
  type MouseEvent as PageClick,
  useId,
  type ReactNode,
  useState,
  useContext,
  useEffect,
} from 'react'
import { BILLBOARD, SESSION_SHEET } from './billboard-lines'
import { InlineIcon, PlayIcon, Icon, type IconName } from './ds/icons'
import {
  AgainstMark,
  EvidenceDetails,
  EvidenceText,
  StrengthMark,
  EvidenceKey,
  EvidenceLine,
  FilmHeader,
  FilmHeaderSkeleton,
} from './ds/film-header'
import { Hint, PageHeader } from './ds/page-head'
import { ScreenBackLink } from './ds/screen-back-link'
import { noteWithConfidence, ratingText } from './ds/nota'
import { sessionSourceText, ownSourceText } from './account-labels'
import {
  FIELD,
  buttonClass,
  CHOSEN_CHECKED,
  CHOSEN_PRESSED,
  PAGE_ACTION,
  formButtonClass,
} from './ds/button-class'
import { AppLink, PendingLine } from './ds/button'
import { filmActionSubmit } from '#/content/gallery'
import {
  declaredOf,
  FILM_ACTIONS,
  FILM_PAGE,
  SECTION_IDS,
  type FilmSection,
  SECTION_SCROLL,
  fichaOf,
  hasWhy,
  sectionsOf,
  NAME_PAGE,
  FILM_LIST,
  FILM_SOCIAL,
  type LoadPredictionBreakdown,
  PredictionBreakdownLoader,
  PEOPLE_SECTION_ID,
  useContentNotesLoader,
  viewerFacts,
  whyTitle,
} from './film-declared'
import {
  filmActionPath,
  sideOfRating,
  sideOfReaction,
  STATEMENT_SIDES,
  VETO_OFFER_MAX,
  type FilmNotice,
  type FilmRefusal,
  type StatementSide,
  type ShowDone,
  CHOICE_PATH,
  UNSEE_UNDO_MS,
  watchPagePath,
} from '#/content/person-action'
import {
  FILM_RATING_ID,
  signInPath,
  titlePath,
  titleListsPath,
} from '#/content/paths'
import { TextArea, TextField } from './ds/field'
import { Sheet } from './ds/sheet'
import { useHydrated, ValidatedForm, PostAnswers } from './post-form'
import { RatingScale } from './rating-scale'
import { FilmPlayer, FilmWatchForm, PLAY_WIDTH } from './film-watch'
import { shortDate, dayAndMonth, BACK_TO_EXPLORE } from './dates'
import {
  QueryClientContext,
  useQuery,
  QueryClient,
} from '@tanstack/react-query'
import type {
  FriendsWatchedView as FriendsWatchedData,
  PredictionBreakdownView,
  TitlePage,
  TitleSocial as FilmSocialData,
  WatchOffers as WatchProviders,
} from '@filmes/finder/title-page'
import {
  BREAKDOWN as TITLE_BREAKDOWN,
  TITLE_PAGE,
  breakdownLines,
} from '@filmes/finder/title-page'
import { scoreOf, strongestLine } from '#/content/player-details'
import { ServiceLogo } from './explore-tabs'
import { WATCH, providerGroups, type ProviderGroup } from './service-ids'
import {
  FactsAgeRating,
  FilmViewDetails,
  ContentNotesSection,
} from './film-details'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { useShowControls } from './show-controls'
import { ShowSeasons } from './stale-sessions'
import { useRouter } from '@tanstack/react-router'
import { EmptyState } from './ds/notice'
import { stampPoster } from './gallery-query'
import {
  nameClicks,
  useBack,
  useVoteBack,
  keepOnOpen,
  type KeptSheet,
} from './came-from'
import { useVisitorSignIn } from './visitor-sign-in'
import { type FilmViewData, filmViewQuery, answerOf } from './my-taste-queries'
import { hasMore, shelfOf } from '#/content/gallery-search'
import { initialsOf } from './social-queries'
import { cardLabel, type SeenMark } from '@filmes/finder/title-card'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { Segmented } from './ds/segmented'
import { publicListPath } from '#/content/session-request'
import { LinkList } from './ds/fold-row'
import { SpoilerFold } from './feed'
import { FEED, excerpt } from './social-labels'
import type { FilmSheet as SheetData } from '#/platform/session-votes'
import { cx } from './ds/cx'
import { scrollSheetTo } from './ds/sheet-behaviour'

/** The loader the page gave, or null. */
const usePredictionBreakdownLoader = () => useContext(PredictionBreakdownLoader)

const BREAKDOWN = {
  title: TITLE_BREAKDOWN.title,
  /** Once, at the end of the "previsto" line whose names open the panel (#1349): before, "(como?)" followed each name. */
  how: 'como chegamos nisso?',
  /** After it, where it is said (the Cartaz's first card, #1405). */
  tap: 'Toque no nome.',
  open: (who: string, value: string) => `${who} ${value}: como chegamos nisso`,
  none: TITLE_BREAKDOWN.none,
  loading: 'Carregando…',
  failed: 'Não deu para carregar a conta agora.',
} as const

/** The panel's lines, for a breakdown already loaded. `who` is "Você" or her name. */
function PredictionBreakdownPanel({
  breakdown,
  who,
}: {
  breakdown: PredictionBreakdown
  who: string
}) {
  const { prediction } = breakdown
  return (
    <div className="flex flex-col gap-xs border-l-2 border-rule pl-md">
      <p className="font-display text-label text-ink-2 uppercase">
        {BREAKDOWN.title}
      </p>
      {prediction === null ? (
        <p className="text-evidence text-ink-2">{BREAKDOWN.none}</p>
      ) : (
        <ul className="flex flex-col gap-xs text-evidence tabular-nums">
          {breakdownLines(breakdown, who).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

type Loaded =
  | { state: 'loading' | 'failed' }
  | { state: 'done'; breakdown: PredictionBreakdown }

/** Which Presente's panel is open and what it loaded: one at a time, a
 * second tap on her name closes it. Loads when it opens, from the tap. */
function useBreakdown(load: LoadPredictionBreakdown | null) {
  const [shown, setShown] = useState<{
    person: string
    loaded: Loaded
  } | null>(null)
  const toggle = (person: string, film: string) => {
    if (load === null) return
    if (shown?.person === person) {
      setShown(null)
      return
    }
    setShown({ person, loaded: { state: 'loading' } })
    const settle = (loaded: Loaded) =>
      setShown((now) => (now?.person === person ? { person, loaded } : now))
    load(person, film).then(
      (breakdown) =>
        settle(breakdown ? { state: 'done', breakdown } : { state: 'failed' }),
      () => settle({ state: 'failed' }),
    )
  }
  return { shown, toggle }
}

/** The open panel: loading, failed, or the breakdown. */
function BreakdownSection({
  loaded,
  who,
  id,
}: {
  loaded: Loaded
  who: string
  /** For the name that opens it (`aria-controls`). */
  id: string
}) {
  return (
    <div id={id}>
      {loaded.state === 'done' ? (
        <PredictionBreakdownPanel breakdown={loaded.breakdown} who={who} />
      ) : (
        <p role="status" className="text-meta text-ink-2">
          {loaded.state === 'failed' ? (
            BREAKDOWN.failed
          ) : (
            <PendingLine label={BREAKDOWN.loading} />
          )}
        </p>
      )}
    </div>
  )
}

/** One Presente's Nota prevista on the line. */
type PredictedEntry = {
  slug: string
  /** "Você" or her name. */
  label: string
  /** "8,3". */
  text: string
  /** How sure it is, 0 to 1 (#1702): "8,3 (84%)". */
  confidence?: number
}

const shownText = (entry: PredictedEntry) =>
  noteWithConfidence(entry.text, entry.confidence)

/** The "previsto" line where each name opens her panel below it: "previsto · Você 8,3 · Iara 7,1 · como chegamos nisso?
 * Toque no nome.", the last sentence on the Cartaz's first card only (#1405). The number is the app's reading, in the aisle
 * light's ink, outside the button (mark-ink never on a button); the invitation is said once, at the end (#1349). */
function ExplainedPredicted({
  title,
  entries,
  film,
  load,
  invite = true,
}: {
  title: string
  entries: readonly PredictedEntry[]
  film: string
  load: LoadPredictionBreakdown
  /** Ends in "Toque no nome."; on the Cartaz, the first card only (#1405). */
  invite?: boolean
}) {
  const { shown, toggle } = useBreakdown(load)
  const panel = useId()
  const open = entries.find((e) => e.slug === shown?.person)
  return (
    <div className="flex flex-col gap-sm">
      <p className="text-meta text-ink-2 tabular-nums">
        {title}
        {entries.map((entry) => (
          <span key={entry.slug}>
            {' · '}
            <button
              type="button"
              aria-expanded={shown?.person === entry.slug}
              aria-controls={shown?.person === entry.slug ? panel : undefined}
              aria-label={BREAKDOWN.open(entry.label, shownText(entry))}
              onClick={() => toggle(entry.slug, film)}
              className="relative inline-flex min-h-6 cursor-pointer items-center underline decoration-dotted underline-offset-2 after:absolute after:top-1/2 after:left-1/2 after:h-touch after:w-[max(100%,44px)] after:-translate-1/2 after:content-['']"
            >
              {entry.label}
            </button>{' '}
            <span aria-hidden="true" className="font-semibold text-mark-ink">
              {shownText(entry)}
            </span>
          </span>
        ))}
        <span aria-hidden="true">
          {' · '}
          {BREAKDOWN.how}
          {invite && ` ${BREAKDOWN.tap}`}
        </span>
      </p>
      {shown && open && (
        <BreakdownSection loaded={shown.loaded} who={open.label} id={panel} />
      )}
    </div>
  )
}

const FRIENDS_WATCHED = {
  title: 'Amigos que viram',
  /** "esta série" on a Série de TV's page (#1043). */
  empty: (kind: 'film' | 'show' = 'film') =>
    `Ninguém que você segue registrou ${kind === 'show' ? 'esta série' : 'este filme'}.`,
  average: (n: number) => `Média dos amigos: ${ratingText(n)}`,
} as const

// "Em N Listas" and "Nos Favoritos de" (#1174, map #1173), on the film page: the public Listas that hold the film, the ones
// of whom she follows first, each a row to the Lista's page, with the way to all of them when there are more; and the
// Pessoas who have the film among their Favoritos, under the tabs Amigos (whom she follows) and Todos, each a link to her
// Perfil. The engine already left out what she may not see. A part with nothing does not show. The tabs are two radios and
// CSS, so they work before the JavaScript, like the rest of the film page.

type FilmSocialKind = 'film' | 'show'

function FilmSocial({
  social,
  kind = 'film',
}: {
  social: FilmSocialData
  kind?: FilmSocialKind
}) {
  const { lists, favorites } = social
  return (
    <>
      {lists.total > 0 && (
        <section className="flex flex-col gap-2">
          <FilmListRows
            title={FILM_SOCIAL.lists.title(lists.total)}
            lists={lists.lists}
          />
          {lists.more && (
            <AppLink
              href={titleListsPath(lists.film, kind)}
              className="inline-flex min-h-11 items-center self-start text-control-s text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              {FILM_SOCIAL.lists.all(lists.total)}
            </AppLink>
          )}
        </section>
      )}
      {favorites.total > 0 && (
        <FavoritedPeople favorites={favorites} kind={kind} />
      )}
    </>
  )
}

/** The Listas as rows: the title, whose it is and how many films. */
export function FilmListRows({
  title,
  lists,
}: {
  title?: string
  lists: readonly ListWithFilm[]
}) {
  return (
    <LinkList
      title={title}
      items={lists.map((list) => ({
        href: publicListPath(list.owner.handle, list.id),
        label: list.title,
        hint: [
          FILM_SOCIAL.lists.by(list.owner.name),
          FILM_LIST.films(list.films),
          list.ranked && FILM_LIST.ranked,
        ]
          .filter(Boolean)
          .join(' · '),
      }))}
    />
  )
}

const TAB =
  'flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-sm px-3 text-control-s text-fg-2 transition-colors duration-(--duration-state) hover:text-fg has-checked:bg-lifted has-checked:font-bold has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-brand-ink'

/** Who has the film among the Favoritos, under Amigos and Todos; Amigos opens first when she follows one of them. */
function FavoritedPeople({
  favorites,
  kind,
}: {
  favorites: FavoritedBy
  kind: FilmSocialKind
}) {
  const name = useId()
  const { title, tabs, noFriends, more } = FILM_SOCIAL.favorites
  const friendsFirst = favorites.friends.length > 0
  const rest = favorites.total - favorites.everyone.length
  return (
    <section aria-label={title} className="group flex flex-col gap-3">
      <h2 className="text-title-m">{title}</h2>
      <div
        role="radiogroup"
        aria-label={title}
        className="inline-flex w-full rounded-md bg-sunken p-1 font-ui"
      >
        <label className={TAB}>
          <input
            type="radio"
            name={name}
            data-tab="friends"
            defaultChecked={friendsFirst}
            className="sr-only"
          />
          {tabs.friends}
        </label>
        <label className={TAB}>
          <input
            type="radio"
            name={name}
            data-tab="everyone"
            defaultChecked={!friendsFirst}
            className="sr-only"
          />
          {tabs.everyone}
        </label>
      </div>
      <div className="hidden flex-col gap-2 group-has-[[data-tab=friends]:checked]:flex">
        {favorites.friends.length === 0 ? (
          <p className="text-body-m text-fg-2">{noFriends(kind)}</p>
        ) : (
          <People label={tabs.friends} people={favorites.friends} />
        )}
      </div>
      <div className="hidden flex-col gap-2 group-has-[[data-tab=everyone]:checked]:flex">
        <People label={tabs.everyone} people={favorites.everyone} />
        {rest > 0 && <p className="text-caption text-fg-2">{more(rest)}</p>}
      </div>
    </section>
  )
}

function People({
  label,
  people,
}: {
  label: string
  people: FavoritedBy['everyone']
}) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {people.map((person) => (
        <li key={person.handle}>
          <AppLink
            href={`/u/${person.handle}`}
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-raised px-4 text-control-s text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            {person.name}
          </AppLink>
        </li>
      ))}
    </ul>
  )
}

// "Amigos que viram" (#600, map #459), on the film page: the latest watch of the film the viewer sees in the Histórico of
// each Pessoa she follows (`friendsWatched`, #1744), newest first, with her Nota, the day, the start of what she thought
// (folded when it has a Spoiler) and a link to the watch's page (#1743: its own, the Perfil's Histórico has no anchor per
// watch); then the average of their Notas, which the engine gives with 2 or more.
//
// The redesign (#990): the design system's tones; each friend's Nota as a number, the one she chose, so plain text,
// not the app's amber.

function FriendsWatched({
  friends,
  kind = 'film',
}: {
  friends: FriendsWatchedData
  kind?: 'film' | 'show'
}) {
  return (
    <section aria-label={FRIENDS_WATCHED.title} className="flex flex-col gap-2">
      <h2 className="text-title-m">{FRIENDS_WATCHED.title}</h2>
      {friends.friends.length === 0 ? (
        <p className="text-body-m text-fg-2">{FRIENDS_WATCHED.empty(kind)}</p>
      ) : (
        <ul className="flex flex-col">
          {friends.friends.map((friend) => (
            <Friend key={friend.entry.id} friend={friend} />
          ))}
        </ul>
      )}
      {friends.average !== null && (
        <p className="text-caption text-fg-2 tabular-nums">
          {FRIENDS_WATCHED.average(friends.average)}
        </p>
      )}
    </section>
  )
}

function Friend({ friend }: { friend: FriendWatched }) {
  const { person, entry } = friend
  const who = entry.rewatched
    ? FEED.rewatched(person.name)
    : FEED.watched(person.name)
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3">
      <p className="text-caption text-fg-2">
        <AppLink
          href={watchPagePath(person.handle, entry)}
          className="inline-flex min-h-11 items-center text-control-m text-fg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          {who}
        </AppLink>
        {entry.watched !== null && (
          <span className="tabular-nums"> · {shortDate(entry.watched)}</span>
        )}
      </p>
      {entry.rating !== null && (
        <p
          aria-label={FEED.ratingLabel(entry.rating)}
          className="text-control-s text-fg tabular-nums"
        >
          {FEED.rating(entry.rating)}
        </p>
      )}
      {entry.writeup !== null && (
        <Writeup text={entry.writeup} spoiler={entry.spoiler} />
      )}
    </li>
  )
}

/** The start of the Resenha; folded when it has a Spoiler. */
function Writeup({ text, spoiler }: { text: string; spoiler: boolean }) {
  const body = (
    <p className="text-body-m text-pretty break-words whitespace-pre-line">
      {excerpt(text)}
    </p>
  )
  if (!spoiler) return body
  return (
    <SpoilerFold
      className="text-body-m"
      summaryClassName="min-h-11 content-center text-brand-ink underline underline-offset-4"
    >
      {body}
    </SpoilerFold>
  )
}

// The pieces of "Por que" that the Cartaz card and the film's sheet both show: one line of Evidência and the Nota prevista
// line. Their own module, so the card and the sheet do not import each other.

/** Their names as the Cartaz says them: the Dono who looks is "Você" (#277). */
const namesOf = (people: readonly BillboardPerson[]) => BILLBOARD.names(people)

/** One line of "Por que": the Força, then whose it is and the engine's text, with the Fonte below. A line against the film
 * (a Já visto) says "pesa contra" after it, never read as a reason to like it (#272). */
export function BillboardEvidence({
  line,
  people,
}: {
  line: BillboardLine
  people: ReadonlyMap<string, BillboardPerson>
}) {
  const who = line.people.flatMap((slug) => people.get(slug) ?? [])
  return (
    <li className="grid grid-cols-[max-content_minmax(0,1fr)] gap-md text-body-m wrap-anywhere">
      <span className="flex h-lh items-center">
        <StrengthMark strength={line.strength} against={line.against} />
      </span>
      <span>
        {who.length > 0 && (
          <>
            <span className="font-semibold">{namesOf(who)}:</span>{' '}
          </>
        )}
        <EvidenceText text={line.text} />
        {line.against && (
          <>
            {' '}
            <AgainstMark />
          </>
        )}
        {line.source && (
          <span className="block text-caption text-fg-2">
            {sessionSourceText(line.source)}
          </span>
        )}
        {line.details && line.details.length > 0 && (
          <EvidenceDetails
            details={line.details}
            sourceText={sessionSourceText}
          />
        )}
      </span>
    </li>
  )
}

type PredictedProps = {
  ratings: readonly BillboardPrediction[]
  people: readonly BillboardPerson[]
  /** The film's id, for the breakdown. */
  film?: string
  /** The names open "Como chegamos nisso" where the page gives a loader;
   * the Cartaz card's line is plain, its sheet explains (#1644). */
  explain?: boolean
}

/** Each Presente's Nota prevista, in the people's order, under the title of "Por que": "previsto · Ana 8,3 (84%) · Iara 7,1
 * (60%)", the numbers in the aisle light's ink, each with how sure it is when the version kept its spread (#1702). Her name
 * carries the hint of how many taste neighbours back it, when the version kept it; where the page gives a loader (#651), it
 * opens "Como chegamos nisso" instead, unless `explain` is off (the Cartaz card, #1644). A Presente with no Nota prevista is
 * left out of the line (#263), and with nobody to name there is no line (#1349): "ninguém de gosto parecido viu ainda" on
 * every card said nothing. */
export function Predicted({
  ratings,
  people,
  film,
  explain = true,
}: PredictedProps) {
  const { card } = BILLBOARD
  const load = usePredictionBreakdownLoader()
  const predicted = new Map(ratings.map((p) => [p.person, p]))
  const shown = people.flatMap((person) => {
    const rating = predicted.get(person.slug)
    return rating ? [{ person, rating }] : []
  })
  if (shown.length === 0) return null
  if (explain && load !== null && film !== undefined)
    return (
      <ExplainedPredicted
        title={card.predicted}
        entries={shown.map(({ person, rating }) => ({
          slug: person.slug,
          label: person.label,
          text: rating.text,
          ...(rating.confidence !== undefined && {
            confidence: rating.confidence,
          }),
        }))}
        film={film}
        load={load}
      />
    )
  return (
    <p className="text-caption text-fg-2 tabular-nums">
      {card.predicted}
      {shown.map(({ person, rating }) => {
        const hint =
          rating.raters === undefined ? null : card.predictedHint(rating.raters)
        return (
          <span key={person.slug}>
            {' · '}
            {hint === null ? (
              person.label
            ) : (
              <Hint label={card.predictedLabel(person.label, hint)} hint={hint}>
                {person.label}
              </Hint>
            )}{' '}
            <span className="font-semibold whitespace-nowrap text-mark-ink">
              {noteWithConfidence(rating.text, rating.confidence)}
            </span>
          </span>
        )
      })}
    </p>
  )
}

/** How many lines through no elo show before their fold. */
const LOOSE_SHOWN = 3

/** How many lines of an elo show before its fold. */
const ELO_SHOWN = 2

type EloLine = {
  readonly text: string
  readonly details?: ReadonlyArray<{ readonly text: string }>
}

/** The lines through no elo first, in their order, then one group per elo, in the order of its strongest line (#1591). */
function byElo<L extends EloLine>(lines: readonly L[]) {
  const loose: L[] = []
  const groups = new Map<LineLink, L[]>()
  for (const line of lines) {
    const link = lineLink(line)
    if (link === null) loose.push(line)
    else groups.set(link, [...(groups.get(link) ?? []), line])
  }
  return { loose, groups: [...groups] }
}

/** A fold of lines past the first ones: "Mais 2 em elenco". */
function MoreLines({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <details className="group/more flex flex-col">
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-sm text-control-s text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
        <InlineIcon
          name="chevron"
          className="size-4 shrink-0 text-fg-2 transition-[rotate] group-open/more:rotate-180 motion-reduce:transition-none"
        />
        {label}
      </summary>
      <ul aria-label={label} className="mt-xs flex flex-col gap-2.25">
        {children}
      </ul>
    </details>
  )
}

/** A film's lines grouped by elo (#1591): the lines through no elo (the neighbours, a Declarado, a Já visto) first, the
 * strongest few with the rest folded, then one group per elo, "Elenco · 2", each folding past its first two. `render` draws
 * a line as an `<li>`; `after` goes last in the loose list (who has no Fato). */
function EloGroups<L extends EloLine>({
  lines,
  label,
  render,
  after,
}: {
  lines: readonly L[]
  /** The list's name for a screen reader. */
  label: string
  render: (line: L) => ReactNode
  after?: ReactNode
}) {
  const { loose, groups } = byElo(lines)
  const base = useId()
  return (
    <div className="flex flex-col gap-md">
      {(loose.length > 0 || after) && (
        <div className="flex flex-col">
          <ul aria-label={label} className="flex flex-col gap-2.25">
            {loose.slice(0, LOOSE_SHOWN).map(render)}
            {after}
          </ul>
          {loose.length > LOOSE_SHOWN && (
            <MoreLines label={BILLBOARD.more(loose.length - LOOSE_SHOWN)}>
              {loose.slice(LOOSE_SHOWN).map(render)}
            </MoreLines>
          )}
        </div>
      )}
      {groups.map(([link, its]) => {
        const name = BILLBOARD.elo[link]
        const id = `${base}-${link}`
        return (
          <div key={link} className="flex flex-col gap-xs">
            <p id={id} className="text-control-s font-semibold text-fg-2">
              {BILLBOARD.eloCount(name, its.length)}
            </p>
            <ul aria-labelledby={id} className="flex flex-col gap-2.25">
              {its.slice(0, ELO_SHOWN).map(render)}
            </ul>
            {its.length > ELO_SHOWN && (
              <MoreLines
                label={BILLBOARD.eloMore(its.length - ELO_SHOWN, name)}
              >
                {its.slice(ELO_SHOWN).map(render)}
              </MoreLines>
            )}
          </div>
        )
      })}
    </div>
  )
}

const SHARE = {
  label: 'Compartilhar',
  copied: 'Copiado',
  manual: 'Selecione o link abaixo para copiar.',
} as const

// Compartilhar (#655): the system share sheet where the browser has one (a phone, Safari), else the text and the link
// on the clipboard, with the same "Copiado" a copy button gives; where the clipboard refuses too, the link to select
// by hand. Dismissing the sheet says nothing.

type State = 'ready' | 'copied' | 'manual'

/** Shares, or copies when the browser has no sheet or the page may not
 * open one (an iframe without `web-share`); what to say after. */
async function shareOrCopy(data: {
  title: string
  text: string
  url: string
}): Promise<State> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data)
      return 'ready'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return 'ready'
    }
  }
  try {
    await navigator.clipboard.writeText(`${data.text} ${data.url}`)
    return 'copied'
  } catch {
    return 'manual'
  }
}

type ShareButtonProps = {
  url: string
  /** The share sheet's title. */
  title: string
  /** The message before the link: "Vem escolher o filme de hoje:". */
  text: string
  /** Drawn before the word, as a menu row does. */
  icon?: ReactNode
  className?: string
}

export function ShareButton({
  url,
  title,
  text,
  icon,
  className,
}: ShareButtonProps) {
  const [state, setState] = useState<State>('ready')
  const copied = state === 'copied'
  // "Copiado" takes the word's place on the button, in a cell as wide as the wider of the two, so the row around it does not
  // move (#1238); the status says it for the screen reader.
  return (
    <div className="flex flex-col gap-xs">
      <button
        type="button"
        aria-label={SHARE.label}
        className={className}
        onClick={async () => setState(await shareOrCopy({ title, text, url }))}
      >
        {copied ? <InlineIcon name="check" className="size-4" /> : icon}
        <span className="grid">
          <span
            className={copied ? 'invisible [grid-area:1/1]' : '[grid-area:1/1]'}
          >
            {SHARE.label}
          </span>
          <span
            aria-hidden
            className={copied ? '[grid-area:1/1]' : 'invisible [grid-area:1/1]'}
          >
            {SHARE.copied}
          </span>
        </span>
      </button>
      <p
        role="status"
        className={state === 'manual' ? 'px-md text-meta' : 'sr-only'}
      >
        {copied && SHARE.copied}
        {state === 'manual' && SHARE.manual}
      </p>
      {state === 'manual' && (
        <input
          aria-label={SHARE.label}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className={FIELD}
        />
      )}
    </div>
  )
}

// The film page's actions (#473): the logged-in Dono gives or changes her Nota, says why (a Declarado for, against or
// misto, #1542), vetoes the film after a Nota from 1 to 3 or takes the Veto out, opens a new Sessão of films like it,
// or the film on IMDb and Letterboxd. A Série de TV's page (#529) has the same actions in a series' words, without
// Letterboxd, which has no TV (#930). Each form posts to `/filme/<id>/acao`, which runs the `pessoa` action the
// engine already has and comes back to the page; with the JavaScript it posts by `fetch` (`ValidatedForm`), and the
// Galeria's sheet keeps the answer in place (#990).
//
// The critique (#970): the first button fits where she is with the film (`leadOf`): on one she saw, "Registrar que vi"; on
// one she has not, "Quero ver" (her Lista do Finder, #564), and once it is on a list of hers, "Nova Sessão parecida com
// este". The Nota is one tap.
//
// The redesign (#990): what she does most sits together under the head, within the thumb's reach on a phone: the
// first button, the one velvet of the screen, across the width; the other one-tap actions in one row of compact
// outline buttons under it (#1454). The 1 to 10 scale under them.
//
// Seen only in the swipe (#1542): "Vi, sem nota", "Já vi, mas reveria" and "Nunca mais" left the page, so seeing a
// film is saying a Nota. A tap on a number records it and opens "Quer dizer por quê?": the Declarado, its side preset
// from the Nota, and with a Nota from 1 to 3 the Veto of the film. The same field sits under the Nota, open, while
// she has a Nota and no Declarado; with one, it shows it with Editar.
//
// One ask at a time (#1592): after a low Nota the page asked why, what she thinks and Nunca mais at once, under "Registrar
// que vi" still the velvet. Now "Quer dizer por quê?" comes alone, and "Nunca mais quer ver?" only once she answered it or
// said "Agora não"; a rated film has no velvet first button, "Registrar que vi" is one of the compact ones. Without the
// JavaScript nothing can be dismissed, so the page shows both, as before.
//
// Back to the vote (#1648): opened from a vote's card, the velvet is "Voltar à votação", not "Nova Sessão parecida
// com este", which would pull her out of the vote; what would have been first joins the row.

type Kind = 'film' | 'show'

/** What the last form did, or why not, under the actions. */
function FilmActionStatus({
  notice,
  refusal,
  kind = 'film',
  action,
  undoUntil,
}: {
  notice?: FilmNotice
  refusal?: FilmRefusal
  kind?: Kind
  /** Where Não vi's "Desfazer" posts (#2029); without it, no Desfazer. */
  action?: string
  /** When the server's hold of the Não vi runs out (epoch ms). */
  undoUntil?: number
}) {
  if (refusal)
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-md border border-error bg-raised px-3.5 py-3 text-body-m text-error"
      >
        <Icon name="alert" size={20} className="mt-0.5 shrink-0" />
        <span>{FILM_ACTIONS.refusals[refusal]}</span>
      </p>
    )
  if (!notice) return null
  const shown =
    (kind === 'show' &&
      (FILM_ACTIONS.showNotices as Partial<Record<FilmNotice, string>>)[
        notice
      ]) ||
    FILM_ACTIONS.notices[notice]
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-md bg-sunken px-3.5 py-3 text-body-m text-fg"
    >
      <Icon name="check" size={20} className="mt-0.5 shrink-0 text-ok" />
      <span className="flex-1">{shown}</span>
      {notice === 'nao-vi' && action && (
        <UnseeUndo action={action} until={undoUntil} />
      )}
    </p>
  )
}

/** "Desfazer" after a Não vi (#2029): it goes away when the server's hold does (`until`, which the redirect carries), never
 * later than `UNSEE_UNDO_MS` from now (a clock ahead of the server's); without the script it stays, and a late one is
 * refused (`expirou`). */
function UnseeUndo({ action, until }: { action: string; until?: number }) {
  const [open, setOpen] = useState(true)
  useEffect(() => {
    const left =
      until === undefined
        ? UNSEE_UNDO_MS
        : Math.min(UNSEE_UNDO_MS, Math.max(0, until - Date.now()))
    const timer = setTimeout(() => setOpen(false), left)
    return () => clearTimeout(timer)
  }, [until])
  if (!open) return null
  return (
    <ValidatedForm
      action={action}
      submit={filmActionSubmit}
      values={{ acao: 'desfazer-nao-vi' }}
      className="flex shrink-0"
    >
      {(busy) => (
        <button
          type="submit"
          disabled={busy}
          className={buttonClass({ variant: 'secondary' })}
        >
          {FILM_ACTIONS.undo}
        </button>
      )}
    </ValidatedForm>
  )
}

/** She saw the film, and every Já visto of it is hers to delete: Vi is a toggle, and a tap is Não vi (#2029). A show's
 * are its episodes', so there Vi only opens and closes the panel. */
const unseeable = (viewer: FilmPageViewer, kind: Kind) =>
  kind === 'film' &&
  !!(viewer.seen || viewer.rating) &&
  viewer.seenElsewhere.length === 0

/** The new Sessão with the film as its Parecido (of shows, for a show). */
const similarPath = (film: string, kind: Kind) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film)}${kind === 'show' ? '&tipo=serie' : ''}`

// The Diário gave way to the Histórico (#1743): logging a watch is the
// Nota with its day, just below: "Registrar que vi" (#1744).
const WATCH_HREF = `#${FILM_RATING_ID}`

/** The page's first button (#970): what fits a film she saw, one she wants, one she has not met; none once she rated it
 * (#1592), where the Nota and what she says of it lead. */
type Lead = 'watch' | 'want' | 'similar' | null

const leadOf = (viewer: FilmPageViewer): Lead =>
  viewer.rating
    ? null
    : viewer.seen
      ? 'watch'
      : viewer.watchlist
        ? 'similar'
        : 'want'

/** Her Lista do Finder, not an import's: the page can take the film off
 * it (the engine's Fonte "filmes", or "filmes, por <slug>"). */
const onOwnList = (viewer: FilmPageViewer) =>
  viewer.watchlist !== null && /^filmes(?:,|$)/.test(viewer.watchlist.source)

/** A one-tap action: a form that is only its button, or a link. */
type Tap = {
  key: string
  label: string
  icon?: IconName
} & (
  | { href: string; kind?: never; fields?: never }
  | { kind: string; fields?: Record<string, string>; href?: never }
)

/** A compact outline button of the row: its own width, never the screen's. */
const TAP_FACE = buttonClass({ variant: 'secondary', className: 'px-3.5' })

function TapAction({ tap, action }: { tap: Tap; action: string }) {
  const face = (
    <>
      {tap.icon && <Icon name={tap.icon} size={20} className="shrink-0" />}
      <span>{tap.label}</span>
    </>
  )
  if (tap.href !== undefined)
    return (
      <AppLink href={tap.href} className={TAP_FACE}>
        {face}
      </AppLink>
    )
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ ...tap.fields, acao: tap.kind }}
      action={action}
      className="flex"
    >
      {(busy) => (
        <>
          <button type="submit" disabled={busy} className={TAP_FACE}>
            {face}
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

/** The first button: the screen's one velvet, at the others' height. */
function LeadAction({
  film,
  kind,
  lead,
  action,
  viewer,
}: {
  film: string
  kind: Kind
  lead: NonNullable<Lead>
  action: string
  viewer: FilmPageViewer
}) {
  const primary = leadLook(viewer)
  if (lead === 'want')
    return (
      <ValidatedForm
        submit={filmActionSubmit}
        values={{ acao: 'quero-ver' }}
        action={action}
        className="flex"
      >
        {(busy) => (
          <>
            <button type="submit" disabled={busy} className={primary}>
              <Icon name="bookmark" size={20} />
              {FILM_ACTIONS.want}
            </button>
          </>
        )}
      </ValidatedForm>
    )
  return lead === 'watch' ? (
    <a href={WATCH_HREF} className={primary}>
      <Icon name="plus" size={20} />
      {FILM_ACTIONS.logWatch}
    </a>
  ) : (
    <AppLink href={similarPath(film, kind)} className={primary}>
      {FILM_ACTIONS.similar[kind]}
    </AppLink>
  )
}

const SEEN_TAP: Tap = {
  key: 'seen',
  kind: 'registrar',
  label: 'Já vi',
  icon: 'eye',
}

/** "Registrar que vi", the page's form of the watch, as one of the row's buttons. */
const WATCH_TAP: Tap = {
  key: 'watch',
  href: WATCH_HREF,
  label: FILM_ACTIONS.logWatch,
  icon: 'plus',
}

/** How the row says she watched it: on a cover's sheet, an unseen film is Já vi in one tap (#2458); anywhere else, the
 * watch's form. */
const logTap = (kind: Kind, viewer: FilmPageViewer, coverSheet: boolean) =>
  coverSheet && kind === 'film' && !viewer.seen && !viewer.rating
    ? SEEN_TAP
    : WATCH_TAP

/** "Quero ver" as one of the row's buttons, when the vote takes the first place (#1648). */
const WANT_TAP: Tap = {
  key: 'want',
  kind: 'quero-ver',
  label: FILM_ACTIONS.want,
  icon: 'bookmark',
}

/** The one-tap actions under the first one, by what she already did;
 * `lead` is the first button's, null when it is none of hers. */
function tapsOf(
  film: string,
  kind: Kind,
  viewer: FilmPageViewer,
  lead: Lead,
  coverSheet: boolean,
): Tap[] {
  return [
    ...(lead === null && leadOf(viewer) === 'want' ? [WANT_TAP] : []),
    ...(lead === 'watch' ? [] : [logTap(kind, viewer, coverSheet)]),
    ...(onOwnList(viewer)
      ? [
          {
            key: 'unwant',
            kind: 'tirar-da-lista',
            label: FILM_ACTIONS.unwant,
            icon: 'bookmark',
          } as const,
        ]
      : []),
    ...vetoTaps(viewer),
    ...(lead === 'similar'
      ? []
      : [
          {
            key: 'similar',
            href: similarPath(film, kind),
            label: FILM_ACTIONS.similar[kind],
          } as const,
        ]),
  ]
}

/** One "tirar o Veto" for each Veto on the film itself; vetoing comes with a low Nota (#1542). */
function vetoTaps(viewer: FilmPageViewer): Tap[] {
  return viewer.vetoes
    .filter((v) => v.onFilm)
    .map((veto) => ({
      key: veto.id,
      kind: 'remover-veto',
      fields: { id: veto.id },
      label: FILM_ACTIONS.unveto(veto.text),
    }))
}

/** Her Nota, 1 to 10, in one tap; a change edits the current one in place. */
function RatingForm({
  action,
  rating,
}: {
  action: string
  rating: FilmPageViewer['rating']
}) {
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ acao: 'nota', substitui: rating ? rating.id : undefined }}
      action={action}
    >
      {(busy) => (
        <>
          <RatingScale
            label={
              rating
                ? rating.id.startsWith('notas_de_episodios:')
                  ? 'Nota calculada pelos episódios: ' + rating.text
                  : FILM_ACTIONS.ratingNow(rating.text, shortDate(rating.date))
                : FILM_ACTIONS.yourRating
            }
            submit="nota"
            value={rating?.value ?? null}
            disabled={busy}
            hint={FILM_ACTIONS.rateHint}
          />
        </>
      )}
    </ValidatedForm>
  )
}

const ROW_ACTION = buttonClass({
  variant: 'quiet',
  className:
    'w-full min-h-14 flex-col gap-1 rounded-md border-(length:--border-width-stroke) border-transparent px-0 text-caption text-fg hover:bg-sunken ' +
    CHOSEN_PRESSED,
})

// An open panel's button is sunken: a class set here, not an `aria-expanded:` variant, keeps the CSS budget.
const rowAction = (open: boolean) =>
  open ? `${ROW_ACTION} bg-sunken` : ROW_ACTION

type RowPanel = 'seen' | 'more' | null

/** The panel open under the row; Vi opens itself when the page lands on her Nota (`#sua-nota`) or after a Nota is sent. */
function useRowPanel(notice: FilmNotice | undefined) {
  const [panel, setPanel] = useState<RowPanel>(
    notice === 'nota' || notice === 'vez' ? 'seen' : null,
  )
  useEffect(() => {
    function openRating() {
      if (window.location.hash === WATCH_HREF) setPanel('seen')
    }
    openRating()
    window.addEventListener('hashchange', openRating)
    return () => window.removeEventListener('hashchange', openRating)
  }, [])
  // Não vi (#2029): the film is not seen any more, and Vi is the panel's button again, closed.
  const [lastNotice, setLastNotice] = useState(notice)
  if (notice !== lastNotice) {
    setLastNotice(notice)
    if (notice === 'nao-vi') setPanel(null)
  }
  const toggle = (open: Exclude<RowPanel, null>) =>
    setPanel(panel === open ? null : open)
  return { panel, toggle }
}

/** The actions of a title's page, a film's (#1975) or a show's (#2829): Quero ver, Vi with her Nota, Compartilhar and Mais in one row. Opening Vi or Mais
 * writes nothing: only a form sent from the panel records a watch. A link to the Nota (`#sua-nota`) opens Vi. */
function FilmPageActions({
  page,
  address,
  notice,
  refusal,
  undoUntil,
  mediaSlot,
}: Pick<FilmViewProps, 'page' | 'notice' | 'refusal' | 'undoUntil'> & {
  address: string
  mediaSlot: MediaSlot
}) {
  const { viewer, id, kind } = page
  const action = filmActionPath(id)
  const hydrated = useHydrated()
  const { panel, toggle } = useRowPanel(notice)
  const extra = useId()
  const login = signInPath(titlePath(id, kind))
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      data-edit-title={page.title}
      data-edit-person={viewer?.person}
      data-edit-version={(viewer && filmVersion(viewer)) || undefined}
      className="flex flex-col gap-3"
    >
      <ActionRow
        page={page}
        address={address}
        login={login}
        action={action}
        panel={panel}
        toggle={toggle}
        extra={extra}
      />
      <FilmActionStatus
        notice={notice}
        refusal={refusal}
        kind={kind}
        action={action}
        undoUntil={undoUntil}
      />
      <MorePanel
        id={extra}
        mediaSlot={mediaSlot}
        kind={kind}
        film={id}
        viewer={viewer}
        action={action}
        login={login}
        hidden={hydrated && panel !== 'more'}
      />
      {viewer && (
        <SeenPanel
          kind={kind}
          viewer={viewer}
          action={action}
          notice={notice}
          hidden={hydrated && panel !== 'seen' && !unseeable(viewer, kind)}
        />
      )}
    </section>
  )
}

/** Quero ver, Vi, Compartilhar and Mais. */
function ActionRow({
  page,
  address,
  login,
  action,
  panel,
  toggle,
  extra,
}: {
  page: FilmPage
  address: string
  login: string
  action: string
  extra: string
} & ReturnType<typeof useRowPanel>) {
  const { viewer } = page
  return (
    <div className="grid grid-cols-4 items-start gap-1">
      <WantAction viewer={viewer} action={action} login={login} />
      <SeenToggle
        kind={page.kind}
        viewer={viewer}
        login={login}
        action={action}
        open={panel === 'seen'}
        onToggle={() => toggle('seen')}
      />
      <ShareButton
        url={address}
        title={page.title}
        text={page.title}
        icon={<Icon name="share" size={20} />}
        className={ROW_ACTION}
      />
      <button
        type="button"
        aria-expanded={panel === 'more'}
        aria-controls={extra}
        className={rowAction(panel === 'more')}
        onClick={() => toggle('more')}
      >
        <Icon name="more" size={20} />
        Mais
      </button>
    </div>
  )
}

/** Where a film's player puts Usar arquivo ou link próprio and Baixar no celular: under Mais, whose element it is. */
type MediaSlot = (slot: HTMLElement | null) => void

/** Under Mais: Parecidos, the Vetos on the title and, for a film that plays, her own media and the download. */
function MorePanel({
  id,
  mediaSlot,
  kind,
  film,
  viewer,
  action,
  login,
  hidden,
}: {
  id: string
  mediaSlot: MediaSlot
  kind: Kind
  film: string
  viewer: FilmPageViewer | null
  action: string
  login: string
  hidden: boolean
}) {
  return (
    <div id={id} hidden={hidden} className="flex flex-wrap gap-2">
      <AppLink
        href={viewer ? similarPath(film, kind) : login}
        className={TAP_FACE}
      >
        {FILM_ACTIONS.similar[kind]}
      </AppLink>
      {viewer &&
        vetoTaps(viewer).map((tap) => (
          <TapAction key={tap.key} tap={tap} action={action} />
        ))}
      <div
        ref={mediaSlot}
        className="flex w-full flex-col items-start gap-2 empty:hidden"
      />
    </div>
  )
}

/** Quero ver, pressed while the film is on one of her lists; a film only on an imported list cannot leave from here. */
function WantAction({
  viewer,
  action,
  login,
}: {
  viewer: FilmPageViewer | null
  action: string
  login: string
}) {
  if (!viewer)
    return (
      <AppLink href={login} className={ROW_ACTION}>
        <Icon name="bookmark" size={20} />
        {FILM_ACTIONS.want}
      </AppLink>
    )
  const listed = !!viewer.watchlist
  return (
    <ValidatedForm
      action={action}
      submit={filmActionSubmit}
      values={{ acao: listed ? 'tirar-da-lista' : 'quero-ver' }}
    >
      {(busy) => (
        <button
          type="submit"
          aria-pressed={listed}
          disabled={busy || (listed && !onOwnList(viewer))}
          className={ROW_ACTION}
        >
          <Icon name={listed ? 'check' : 'bookmark'} size={20} />
          {FILM_ACTIONS.want}
        </button>
      )}
    </ValidatedForm>
  )
}

/** Vi: pressed once she saw the film, with her Nota on it. Before, it opens and closes the panel; after, a tap is Não vi
 * (#2029), and the panel stays open. A Já visto an import or a Sessão gave keeps it the panel's button, which says where it
 * came from. */
function SeenToggle({
  kind,
  viewer,
  login,
  action,
  open,
  onToggle,
}: {
  kind: Kind
  viewer: FilmPageViewer | null
  login: string
  action: string
  open: boolean
  onToggle: () => void
}) {
  if (!viewer)
    return (
      <AppLink href={login} className={ROW_ACTION}>
        <Icon name="eye" size={20} />
        Vi
      </AppLink>
    )
  const watched = !!(viewer.seen || viewer.rating)
  const face = <SeenFace viewer={viewer} watched={watched} />
  if (unseeable(viewer, kind))
    return <UnseeButton action={action} face={face} />
  return (
    <button
      type="button"
      className={rowAction(open)}
      aria-pressed={watched}
      aria-expanded={open}
      aria-controls={FILM_RATING_ID}
      onClick={onToggle}
    >
      {face}
    </button>
  )
}

/** Vi's face: her Nota beside it once she gave one. */
function SeenFace({
  viewer,
  watched,
}: {
  viewer: FilmPageViewer
  watched: boolean
}) {
  return (
    <>
      <Icon name={watched ? 'check' : 'eye'} size={20} />
      <span>
        Vi
        {viewer.rating && (
          <>
            {' '}
            · <span className="sr-only">Nota </span>
            {viewer.rating.value.toLocaleString('pt-BR')}/10
          </>
        )}
      </span>
    </>
  )
}

/** Vi on a film she saw, pressed: a tap is Não vi (#2029). */
function UnseeButton({ action, face }: { action: string; face: ReactNode }) {
  return (
    <ValidatedForm
      action={action}
      submit={filmActionSubmit}
      values={{ acao: 'nao-vi' }}
      className="flex"
    >
      {(busy) => (
        <button
          type="submit"
          aria-pressed
          disabled={busy}
          className={ROW_ACTION}
        >
          {face}
        </button>
      )}
    </ValidatedForm>
  )
}

/** Where her Já vistos of the film came from, when an import or a Sessão gave one: Não vi leaves them (#2029). */
function SeenElsewhere({ sources }: { sources: readonly string[] }) {
  if (sources.length === 0) return null
  return (
    <p className="text-body-m text-fg-2">
      {FILM_ACTIONS.seenElsewhere(
        sources.map((source) => ownSourceText(source) ?? source),
      )}
    </p>
  )
}

/** Under Vi: a film's Já vi when the app does not know she saw it, the scale, and the diary of a new watch. */
function SeenPanel({
  kind,
  viewer,
  action,
  notice,
  hidden,
}: {
  kind: Kind
  viewer: FilmPageViewer
  action: string
  notice?: FilmNotice
  hidden: boolean
}) {
  const { rating } = viewer
  return (
    <div
      id={FILM_RATING_ID}
      hidden={hidden}
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <SeenElsewhere sources={viewer.seenElsewhere} />
      {kind === 'film' && !(viewer.seen || rating) && (
        <TapAction action={action} tap={SEEN_TAP} />
      )}
      <RatingForm action={action} rating={rating} />
      {/* A show's watches are its episodes', beside the seasons. */}
      <details hidden={kind === 'show' && !rating?.watch}>
        <summary
          className={buttonClass({ variant: 'secondary', className: 'w-full' })}
        >
          <Icon name="plus" size={20} />
          Registrar no diário
        </summary>
        <div className="pt-3">
          <FilmWatchForm
            action={action}
            id={rating?.watch ? rating.id : undefined}
            watch={rating?.watch ?? undefined}
          />
        </div>
      </details>
      {rating && (
        <FilmWhy
          action={action}
          kind={kind}
          viewer={viewer}
          rating={rating.value}
          notice={notice}
        />
      )}
    </div>
  )
}

type FilmActionsProps = {
  title: string
  film: string
  viewer: FilmPageViewer
  kind?: Kind
  /** What the last form did, under the buttons that did it. */
  status?: ReactNode
  /** What the last form did: after a Nota, "Quer dizer por quê?" opens (#1542). */
  notice?: FilmNotice
  /** Opened from a vote's card (#1648): its address, the first button. */
  vote?: string | null
  /** Opened from a cover of the Galeria or the Lançamentos (#2458). */
  coverSheet?: boolean
}

/** What she does most with film (or show) `film`, for her: the first button, the one-tap actions and her Nota, with what she
 * says of it under the Nota (#1542). Já vi with no Nota, Já vi mas reveria and Nunca mais are not here: seen is said with a
 * Nota, and the Veto comes with a low one; but the sheet of a cover marks an unseen film Já vi in one tap, as its seal
 * does (#2458). */
/** The first action's look: the play action beside it, a film's or a show's,
 * has the screen's one velvet (#2719), so then it is the outline. */
function leadLook({ playbackPosition, episodePlayback }: FilmPageViewer) {
  const plays =
    playbackPosition || Object.keys(episodePlayback?.households ?? {}).length
  return buttonClass({
    variant: plays ? 'secondary' : 'primary',
    className: 'w-full',
  })
}

function FilmActions({
  title,
  film,
  viewer,
  kind = 'film',
  status,
  notice,
  vote = null,
  coverSheet = false,
}: FilmActionsProps) {
  const action = filmActionPath(film)
  const lead = vote === null ? leadOf(viewer) : null
  const taps = tapsOf(film, kind, viewer, lead, coverSheet)
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      data-edit-title={title}
      data-edit-person={viewer.person}
      data-edit-version={filmVersion(viewer)}
      className="flex flex-col gap-3"
    >
      {vote !== null && (
        <AppLink href={vote} className={leadLook(viewer)}>
          {FILM_PAGE.backToVote}
        </AppLink>
      )}
      {lead && <LeadAction {...{ film, kind, lead, action, viewer }} />}
      {taps.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {taps.map((tap) => (
            <TapAction key={tap.key} tap={tap} action={action} />
          ))}
        </div>
      )}
      {status}
      <div id={FILM_RATING_ID} className="flex scroll-mt-4 flex-col gap-3 pt-2">
        <RatingForm action={action} rating={viewer.rating} />
        {viewer.rating && (
          <FilmWhy
            action={action}
            kind={kind}
            viewer={viewer}
            rating={viewer.rating.value}
            notice={notice}
          />
        )}
        {viewer.rating?.watch && (
          <FilmWatchForm
            action={action}
            id={viewer.rating.id}
            watch={viewer.rating.watch}
          />
        )}
      </div>
    </section>
  )
}

/** Under her Nota (#1542): the Declarado she wrote, with Editar, or the field to write one, open; and right after a Nota,
 * the same in the sheet "Quer dizer por quê?", which closing skips. With a Nota from 1 to 3, "Nunca mais quer ver?" comes
 * after the why, answered or skipped, never beside it (#1592). */
function FilmWhy({
  action,
  kind,
  viewer,
  rating,
  notice,
}: {
  action: string
  kind: Kind
  viewer: FilmPageViewer
  rating: number
  notice?: FilmNotice
}) {
  const live = useHydrated()
  const declared = declaredOf(viewer)
  const vetoPending =
    rating <= VETO_OFFER_MAX && !viewer.vetoes.some((v) => v.onFilm)
  const { asked, setAsked, skipped, skipWhy } = useWhyAsk(
    notice,
    rating,
    declared,
    vetoPending,
  )
  // Before the JavaScript, "Agora não" does nothing: both stay.
  const showVeto = vetoPending && (declared !== null || skipped || !live)
  const side = sideOfRating(rating)
  return (
    <>
      {declared ? (
        <Declared action={action} kind={kind} declared={declared} />
      ) : (
        (!skipped || !vetoPending) && (
          <div className="flex flex-col gap-3">
            <h3 className="text-title-s">{FILM_ACTIONS.why}</h3>
            <StatementForm
              action={action}
              kind={kind}
              side={side}
              onSkip={live && vetoPending ? skipWhy : undefined}
            />
          </div>
        )
      )}
      {/* While the sheet asks, the page's Veto would be the same form twice. */}
      {showVeto && asked === null && <VetoOffer action={action} kind={kind} />}
      {/* Only while asked: closed, its forms would be the page's twice. */}
      {asked && (
        <WhyAskSheet
          asked={asked}
          action={action}
          kind={kind}
          side={side}
          skipWhy={skipWhy}
          close={() => setAsked(null)}
        />
      )}
    </>
  )
}

/** Each new Nota opens the sheet once; the answer that comes back from it (a Declarado, a Veto) is another notice, which
 * closes it. Set while rendering, when what the page says changes, not in an effect. */
function useWhyAsk(
  notice: FilmNotice | undefined,
  rating: number,
  declared: ReturnType<typeof declaredOf>,
  vetoPending: boolean,
) {
  const shouldAsk = notice === 'nota' && declared === null
  const key = `${notice ?? ''}|${rating}|${declared?.id ?? ''}`
  const [asked, setAsked] = useState<'why' | 'veto' | null>(
    shouldAsk ? 'why' : null,
  )
  const [skipped, setSkipped] = useState(false)
  const [askedFor, setAskedFor] = useState(key)
  if (askedFor !== key) {
    setAskedFor(key)
    setAsked(shouldAsk ? 'why' : null)
    setSkipped(false)
  }
  /** "Agora não" on the why: the Veto's turn, if there is one. */
  const skipWhy = () => {
    setSkipped(true)
    setAsked((now) => (now === 'why' && vetoPending ? 'veto' : null))
  }
  return { asked, setAsked, skipped, skipWhy }
}

/** The sheet after a Nota: "Quer dizer por quê?", then the Veto's turn. */
function WhyAskSheet({
  asked,
  action,
  kind,
  side,
  skipWhy,
  close,
}: {
  asked: 'why' | 'veto'
  action: string
  kind: Kind
  side: ReturnType<typeof sideOfRating>
  skipWhy: () => void
  close: () => void
}) {
  const why = asked === 'why'
  return (
    <Sheet
      open
      onClose={why ? skipWhy : close}
      title={why ? FILM_ACTIONS.why : FILM_ACTIONS.vetoAsk[kind]}
      description={why ? FILM_ACTIONS.whyHint : undefined}
    >
      <div className="flex flex-col gap-5">
        {why ? (
          <StatementForm
            action={action}
            kind={kind}
            side={side}
            onSkip={skipWhy}
          />
        ) : (
          <VetoOffer action={action} kind={kind} onSkip={close} />
        )}
      </div>
    </Sheet>
  )
}

/** The Declarado she wrote, how it counts, and Editar, which opens the form with it. */
function Declared({
  action,
  kind,
  declared,
}: {
  action: string
  kind: Kind
  declared: NonNullable<ReturnType<typeof declaredOf>>
}) {
  const side = sideOfReaction(declared.reaction)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body-m">
        {FILM_ACTIONS.declared(declared.text)}{' '}
        <span className="text-fg-2">{FILM_ACTIONS.counts[side]}</span>
      </p>
      <details className="group">
        <summary
          className={buttonClass({
            variant: 'quiet',
            className: 'w-fit min-w-11 cursor-pointer list-none px-0',
          })}
        >
          {FILM_ACTIONS.edit}
        </summary>
        <div className="pt-2">
          <StatementForm
            action={action}
            kind={kind}
            side={side}
            text={declared.text}
            replaces={declared.id}
          />
        </div>
      </details>
    </div>
  )
}

/** "Nunca mais quer ver?", after a Nota from 1 to 3: the Veto of the film, with its reason, as the Nunca mais was (#400). In
 * the sheet (`onSkip`), the sheet's title asks it, and "Agora não" closes. */
function VetoOffer({
  action,
  kind,
  onSkip,
}: {
  action: string
  kind: Kind
  onSkip?: () => void
}) {
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ acao: 'vetar' }}
      action={action}
      className={`flex flex-col gap-3${onSkip ? '' : ' border-t border-line pt-4'}`}
    >
      {(busy) => (
        <>
          {!onSkip && (
            <p className="text-title-s">{FILM_ACTIONS.vetoAsk[kind]}</p>
          )}
          <TextField
            name="texto"
            maxLength={200}
            label={FILM_ACTIONS.vetoText}
            hint={FILM_ACTIONS.vetoHint[kind]}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'danger' })}
            >
              <Icon name="exclude" size={20} />
              {FILM_ACTIONS.veto}
            </button>
            {onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className={buttonClass({ variant: 'quiet' })}
              >
                {FILM_ACTIONS.skip}
              </button>
            )}
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** A Declarado about the film: what she thinks, and whether it counts for
 * it, against it or neither (misto). `replaces` edits one she wrote. */
function StatementForm({
  action,
  kind,
  side,
  text,
  replaces,
  onSkip,
}: {
  action: string
  kind: Kind
  side: StatementSide
  text?: string
  replaces?: string
  onSkip?: () => void
}) {
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ acao: 'declarar', substitui: replaces ? replaces : undefined }}
      action={action}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <TextArea
            name="texto"
            required
            rows={2}
            defaultValue={text}
            label={FILM_ACTIONS.statement[kind]}
            hint={FILM_ACTIONS.statementHint}
          />
          <StatementSides side={side} />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'secondary' })}
            >
              {FILM_ACTIONS.state}
            </button>
            {onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className={buttonClass({ variant: 'quiet' })}
              >
                {FILM_ACTIONS.skip}
              </button>
            )}
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

function StatementSides({ side }: { side: StatementSide }) {
  const sideId = useId()
  return (
    <div
      role="radiogroup"
      aria-labelledby={sideId}
      className="flex flex-wrap items-center gap-2"
    >
      <span id={sideId} className="text-caption text-fg-2">
        {FILM_ACTIONS.side}
      </span>
      {STATEMENT_SIDES.map((value) => (
        <Side key={value} value={value} defaultChecked={value === side}>
          {FILM_ACTIONS.sides[value]}
        </Side>
      ))}
    </div>
  )
}

/** For, misto or against: a radio whose box is the whole 44px pill, the chosen one in bold and with the check, never the
 * colour alone, in the one chosen look (`ds/chosen.ts`, #1423). */
function Side({
  value,
  defaultChecked,
  children,
}: {
  value: string
  defaultChecked?: boolean
  children: string
}) {
  return (
    <label
      className={`group/side inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised px-3.5 text-control-s text-fg ${CHOSEN_CHECKED} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink`}
    >
      <input
        type="radio"
        name="lado"
        value={value}
        defaultChecked={defaultChecked}
        className="sr-only"
      />
      <Icon
        name="check"
        size={16}
        className="hidden group-has-checked/side:block"
      />
      {children}
    </label>
  )
}

/** The film elsewhere: its trailer, the IMDb and, for a film, Letterboxd. */
function FilmLinks({
  film,
  kind = 'film',
  trailer = null,
}: {
  film: string
  kind?: Kind
  trailer?: string | null
}) {
  const id = encodeURIComponent(film)
  const links = [
    ...(trailer ? [[FILM_ACTIONS.trailer, trailer] as const] : []),
    [FILM_ACTIONS.imdb, `https://www.imdb.com/title/${id}/`] as const,
    ...(kind === 'film'
      ? [
          [
            FILM_ACTIONS.letterboxd,
            `https://letterboxd.com/imdb/${id}/`,
          ] as const,
        ]
      : []),
  ]
  return (
    <ul
      aria-label={FILM_ACTIONS.elsewhere}
      className="-mx-2 flex flex-wrap gap-x-2"
    >
      {links.map(([label, href]) => (
        <li key={href}>
          <AppLink
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: 'quiet' })}
          >
            {label}
            <span className="sr-only"> {FILM_ACTIONS.newTab}</span>
          </AppLink>
        </li>
      ))}
    </ul>
  )
}

// What the film's page has that the Galeria's sheet does not (#1175): the shortcuts to its sections
// as links, after her actions; and, for whoever opens it without a Conta, the way in where her own part would be: each action
// is a link to `/entrar`, which comes back to the page.

const SHORTCUT = buttonClass({ variant: 'secondary', className: 'px-3.5' })

function focusSection(button: HTMLButtonElement, section: FilmSection) {
  const target = button
    .closest('article')
    ?.querySelector<HTMLElement>('#' + SECTION_IDS[section])
  if (!target) return
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  if (target.closest('[data-sheet-body]')) scrollSheetTo(target)
  else target.scrollIntoView()
}

/** After her actions (#2829): a shortcut to each section the page has, with the look of the app's tabs. They lead down the
 * page and hide none of it. */
function FilmShortcuts({
  sections,
  linked,
}: {
  sections: readonly FilmSection[]
  /** On the title's own page, each is a link to the section's address. */
  linked: boolean
}) {
  if (sections.length === 0) return null
  return (
    <nav aria-label={FILM_PAGE.shortcuts}>
      <ul className="flex flex-wrap gap-2">
        {sections.map((section) => (
          <li key={section}>
            {linked ? (
              <AppLink href={`#${SECTION_IDS[section]}`} className={SHORTCUT}>
                {FILM_PAGE.sections[section]}
              </AppLink>
            ) : (
              <button
                type="button"
                className={SHORTCUT}
                onClick={(event) => focusSection(event.currentTarget, section)}
              >
                {FILM_PAGE.sections[section]}
              </button>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Where her own part would be, for whoever has no Conta: Entrar, and each thing an account does with the film, saying what
 * it does; every one leads to `/entrar` and back to this page (`back`, its path). */
function FilmSignIn({ back, kind }: { back: string; kind: 'film' | 'show' }) {
  const { signIn } = FILM_PAGE
  const href = signInPath(back)
  return (
    <section
      aria-label={kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4"
    >
      <p className="max-w-[60ch] text-body-m text-pretty">
        {signIn.lead[kind]}
      </p>
      <AppLink
        href={href}
        className={buttonClass({ className: 'sm:self-start' })}
      >
        {signIn.enter}
      </AppLink>
      <ul className="grid gap-2 min-[560px]:grid-cols-3">
        {signIn.actions.map((action) => (
          <li key={action.label}>
            <AppLink
              href={href}
              className="flex h-full min-h-11 flex-col gap-0.5 rounded-md border border-line bg-canvas px-3 py-2.5 text-fg no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="text-control-m">{action.label}</span>
              <span className="text-caption text-pretty text-fg-2">
                {action.does[kind]}
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

// "Onde assistir" on the film page (#990), in the design system: the services that offer the film in Brazil (#482,
// TMDB's watch providers, JustWatch's data), the kinds of offer side by side, each service by its logo with its name
// under it, so nobody has to know a logo; the link out to TMDB's watch page and "dados: JustWatch", which its terms
// ask for. TMDB knows the film with no offer in Brazil: one line says so. Beside the attribution, the day TMDB gave
// the offers (#1175), the cache's. Missing data differs from a confirmed empty list.

function FilmViewWatch({
  providers,
}: {
  /** null or absent: TMDB did not answer or does not know the film. */
  providers: WatchProviders | null | undefined
}) {
  const heading = useId()
  if (providers == null)
    return (
      <section id={SECTION_IDS.watch} className={SECTION_SCROLL}>
        <h2 className="text-title-m">{WATCH.title}</h2>
        <p className="text-body-m text-fg-2">{TITLE_PAGE.unavailable}</p>
      </section>
    )
  const groups = providerGroups(providers)
  return (
    <section
      id={SECTION_IDS.watch}
      aria-labelledby={heading}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <h2 id={heading} className="text-title-m">
        {WATCH.title}
      </h2>
      {groups.length === 0 ? (
        <p className="text-body-m text-fg-2">{WATCH.none}</p>
      ) : (
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {groups.map((group) => (
            <Offers key={group.key} group={group} />
          ))}
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-3 text-caption text-fg-2">
        {groups.length > 0 && providers.link !== null && (
          <AppLink
            href={providers.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-control-s text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            {WATCH.more}
            <span className="sr-only"> {WATCH.newTab}</span>
          </AppLink>
        )}
        <span>{WATCH.attribution}</span>
        <span>{WATCH.checked(dayAndMonth(providers.checkedOn))}</span>
      </p>
    </section>
  )
}

function Offers({ group }: { group: ProviderGroup }) {
  const label = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <p id={label} className="text-caption text-fg-2">
        {group.label}
      </p>
      <ul aria-labelledby={label} className="flex flex-wrap gap-3">
        {group.offers.map((offer) => (
          <li
            key={offer.id}
            className="flex w-16 shrink-0 flex-col items-center gap-1 text-center"
          >
            <ServiceLogo
              name={offer.name}
              logo={offer.logo}
              className="size-12 rounded-md"
            />
            <span className="line-clamp-2 text-caption text-fg">
              {offer.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// A film's (or a Série de TV's) whole page (#990), one component for `/filme/<id>`, `/serie/<id>` and the Galeria's
// sheet. Mobile first, in the design system, in the order the phone reads it:
//
// 1. the head: the backdrop fading into the room, the poster, the title
//    (the Brazilian one, the original under it), the facts that matter
//    (year, duration, genres, the ClassInd seal) and the two Notas;
// 2. her part, right under it and so in the thumb's reach: the first
//    button (#970), the one-tap actions, her 1 to 10 Nota, what the last
//    one did, and what the app knows she did with the film;
// 3. Onde assistir, the synopsis, and "Por que" with every line of her
//    Evidência (#472);
// 4. then the rest: the seasons of a show (#529), Amigos que viram (#600),
//    the Listas it is in and whose Favoritos (#1174),
//    what she thinks in words, the film series, the prizes and lists, the
//    critics, the Ficha técnica (#570), and the film elsewhere.
//
// Nothing here needs the JavaScript: every action is a form that posts and comes back to the page (#473), every link a link.

type FilmViewProps = {
  page: FilmPage
  /** The title page's view model (#2153), the app's too: Onde assistir,
   * Amigos que viram, the Listas and Favoritos, how her Nota prevista came
   * about; null when not read. */
  view?: TitlePage | null
  /** What the last action did, or why not. */
  notice?: FilmNotice
  refusal?: FilmRefusal
  /** When Não vi's "Desfazer" stops (epoch ms, the server's hold, #2029). */
  undoUntil?: number
  /** What a show's last marking did (#529). */
  done?: ShowDone
  /** The title's heading: `h1` on the page, `h2` in the sheet. */
  heading?: 'h1' | 'h2'
  /** The page's whole address (#1175): with it, her
   * actions are the page's row, with Compartilhar. The sheet has none. */
  address?: string
  /** Nobody is logged in (#1175): the way in where her part would be. */
  visitor?: boolean
  /** Opened from a Session (#1534): the night's actions (`top`), right under the head, and each Presente's Evidência
   * (`people`), after "Por que". */
  session?: { top?: ReactNode; people?: ReactNode }
  /** Opened from a vote's card (#1648): its address, her first button. */
  vote?: string | null
  /** Opened from a cover of the Galeria or the Lançamentos (#2458): Já vi
   * in one tap for an unseen film. */
  coverSheet?: boolean
}

const factsOf = (page: FilmPage) =>
  [
    ...(page.year
      ? [
          page.kind === 'show'
            ? FILM_PAGE.years(page.year, page.endYear)
            : String(page.year),
        ]
      : []),
    ...(page.duration
      ? [
          page.kind === 'show'
            ? FILM_PAGE.episodeLength(page.duration)
            : page.duration,
        ]
      : []),
    ...(page.genres.length > 0 ? [page.genres.join(', ')] : []),
  ].join(' · ')

/** What the page's header shows of the film. */
const headerFilm = (page: FilmViewProps['page']) => ({
  title: page.title,
  originalTitle: page.originalTitle,
  facts: factsOf(page),
  posterUrl: page.poster,
  fraction: page.viewer?.playbackFraction,
  backdropUrl: page.details.backdrop,
  imdb: page.imdbRating,
  imdbVotes: FILM_PAGE.votes(page.votesText),
  imdbHref: page.imdbUrl,
  // Once she rated the film, her Nota says it; the prediction goes (#1422).
  predicted: page.viewer?.rating
    ? null
    : (page.viewer?.predicted?.value ?? null),
  predictedConfidence: page.viewer?.predicted?.confidence ?? null,
})

// From a 56rem column (the page from 900px, never the Galeria's sheet, #1360), two columns under the head: her part
// and Onde assistir at the left, in a 20rem column, so every button of hers is in one grid of that width; the
// synopsis, "Por que", the Ficha and the rest at the right. Under it, the two wrappers are `contents`: the phone
// reads the same one column, in the same order.
const COLUMNS =
  'contents @min-[56rem]:grid @min-[56rem]:grid-cols-[20rem_minmax(0,1fr)] @min-[56rem]:items-start @min-[56rem]:gap-x-10'

const SIDE =
  'contents @min-[56rem]:flex @min-[56rem]:flex-col @min-[56rem]:gap-8'

const READ =
  'contents @min-[56rem]:flex @min-[56rem]:min-w-0 @min-[56rem]:flex-col @min-[56rem]:gap-8'

function FilmSynopsis({ page }: { page: FilmPage }) {
  const [expanded, expand] = useState(false)
  if (!page.synopsis) return null
  return (
    <p
      id={SECTION_IDS.synopsis}
      lang={page.synopsisLanguage === 'en' ? 'en' : undefined}
      className={`max-w-[65ch] text-body-l text-pretty ${SECTION_SCROLL}`}
    >
      {!expanded && page.synopsis.length > 300 ? (
        <>
          {page.synopsis.slice(0, 300).replace(/\s+\S*$/, '')}…{' '}
          <button
            type="button"
            className="text-brand-ink underline"
            onClick={() => expand(true)}
          >
            Ler sinopse completa
          </button>
        </>
      ) : (
        page.synopsis
      )}
    </p>
  )
}

/** What the player tells about the film: its facts, her Nota or else her
 * Nota prevista (#2050) and her strongest Evidência (#2052) for the pause
 * screen. */
function playerDetails(
  page: FilmPage,
  viewer: NonNullable<FilmPage['viewer']>,
) {
  const { ageRating, convertedRating, backdrop } = page.details
  return {
    ...page,
    backdrop,
    ageRating: ageRating ?? convertedRating?.rating,
    score: scoreOf(viewer),
    evidence: strongestLine(viewer),
  }
}

/** In place of Assistir, when none of her Casas may play (#2610). */
const PLAYBACK_OFF = 'A reprodução não está liberada nas suas Casas.'

type FilmWatchProps = {
  page: FilmPage
  /** The title's own page (an address to share), where Assistir takes the column's width. */
  paged: boolean
  /** Mais, where the page's player puts what is not Assistir. */
  extras?: HTMLElement | null
}

/** Assistir, or why none of her Casas plays the film. */
function FilmWatch(props: FilmWatchProps) {
  const { page, paged } = props
  if (page.kind === 'show') return null
  if (page.viewer?.playbackOff)
    return <p className="text-body-m text-fg-2">{PLAYBACK_OFF}</p>
  if (page.viewer === null)
    return (
      // In the sheet, Entrar has the velvet where her part would be.
      <AppLink
        href={signInPath(titlePath(page.id, 'film'))}
        className={buttonClass({
          variant: paged ? 'primary' : 'secondary',
          className: PLAY_WIDTH,
        })}
      >
        <PlayIcon />
        Assistir
      </AppLink>
    )
  return <FilmPlayback {...props} viewer={page.viewer} />
}

function FilmPlayback({
  page,
  paged,
  extras,
  viewer,
}: FilmWatchProps & { viewer: FilmPageViewer }) {
  if (!viewer.playbackPosition)
    return (
      <details>
        <summary
          className={buttonClass({
            variant: 'secondary',
            className: `list-none ${PLAY_WIDTH}`,
          })}
        >
          <PlayIcon />
          Assistir
        </summary>
        <div className="flex flex-col items-start gap-3 pt-3">
          <p className="text-body-m">
            Nenhuma fonte de reprodução ativa. Verifique o serviço de debrid na
            sua Casa.
          </p>
          <AppLink
            href="/casas"
            className={buttonClass({ variant: 'secondary' })}
          >
            Abrir Casas
          </AppLink>
        </div>
      </details>
    )
  return (
    <FilmPlayer
      key={page.id}
      fullWidth={paged}
      extras={paged ? extras : undefined}
      resumeNow={
        paged &&
        typeof window !== 'undefined' &&
        window.location.hash === '#continuar'
      }
      film={page.id}
      details={playerDetails(page, viewer)}
      person={viewer.person}
      {...viewer.playbackPosition}
    />
  )
}

function usePageShowControls(page: FilmPage, view: TitlePage | null) {
  const playback = page.viewer?.episodePlayback
  return useShowControls(
    playback
      ? page.seasons.flatMap((s) =>
          s.episodes.filter(
            (e) => playback.households[e.season + ':' + e.number],
          ),
        )
      : [],
    view?.viewerProgress && {
      ...view.viewerProgress,
      interrupted: playback?.interrupted,
    },
  )
}

function FilmView({
  page,
  view = null,
  done,
  heading = 'h1',
  address,
  session,
  ...own
}: FilmViewProps) {
  const show = usePageShowControls(page, view)
  const [extras, mediaSlot] = useState<HTMLElement | null>(null)
  const paged = address !== undefined
  return (
    <article className="@container flex flex-col gap-8 font-ui text-fg">
      <FilmHeader
        as={heading}
        bleed
        film={headerFilm(page)}
        badge={<FactsAgeRating details={page.details} />}
      />
      {show.controls}
      <FilmWatch page={page} paged={paged} extras={extras} />
      {session?.top}
      <div className={COLUMNS}>
        <div className={SIDE}>
          <OwnPart
            {...own}
            address={address}
            page={page}
            mediaSlot={mediaSlot}
            shortcuts={
              (page.kind === 'show' || !paged || page.viewer) && (
                <FilmShortcuts sections={sectionsOf(page)} linked={paged} />
              )
            }
          />
          <FilmViewWatch providers={view?.watch ?? null} />
        </div>
        <div className={READ}>
          <FilmSynopsis page={page} />
          {hasWhy(page.viewer) && (
            <WhyLines viewer={page.viewer} breakdown={view?.you?.breakdown} />
          )}
          {session?.people}
          {page.kind === 'show' && (
            <ShowSeasons
              show={show}
              page={page}
              done={done}
              viewerProgress={view?.progress}
            />
          )}
          {view?.friends && (
            <FriendsWatched friends={view.friends} kind={page.kind} />
          )}
          {view?.social && <FilmSocial social={view.social} kind={page.kind} />}
          <FilmCollectionsAndReviews page={page} />
          <FilmViewDetails details={fichaOf(page)} />
          <FilmLinks film={page.id} kind={page.kind} trailer={page.trailer} />
        </div>
      </div>
    </article>
  )
}

function FilmCollectionsAndReviews({ page }: Pick<FilmViewProps, 'page'>) {
  return (
    <>
      {' '}
      {page.series.map((series) => (
        <RelatedFilms
          key={series.id}
          heading={FILM_PAGE.series(series.name)}
          films={series.films}
        />
      ))}
      {page.tmdbCollection && (
        <RelatedFilms
          heading={FILM_PAGE.tmdbCollection(page.tmdbCollection.name)}
          films={page.tmdbCollection.films}
        />
      )}
      <Lines
        heading={FILM_PAGE.distinctions}
        lines={[...page.awards, ...page.curatedLists]}
      />
      <Lines heading={FILM_PAGE.critics} lines={page.critics} />
    </>
  )
}

/** Under the head: her part; for a visitor, the way in (#1175); and with no viewer otherwise (the sheet of a read that had
 * none), only what the last action said. */
function OwnPart({
  address,
  page,
  notice,
  refusal,
  undoUntil,
  visitor = false,
  vote = null,
  coverSheet = false,
  mediaSlot,
  shortcuts,
}: { mediaSlot: MediaSlot; shortcuts: ReactNode } & Pick<
  FilmViewProps,
  | 'page'
  | 'notice'
  | 'refusal'
  | 'undoUntil'
  | 'address'
  | 'visitor'
  | 'vote'
  | 'coverSheet'
>) {
  if (page.viewer)
    return (
      <ViewerPart
        address={address}
        page={page}
        viewer={page.viewer}
        notice={notice}
        refusal={refusal}
        undoUntil={undoUntil}
        vote={vote}
        coverSheet={coverSheet}
        mediaSlot={mediaSlot}
        shortcuts={shortcuts}
      />
    )
  return (
    <>
      {visitor && address ? (
        <section
          aria-label={page.kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
        >
          <FilmPageActions
            key={page.id}
            page={page}
            address={address}
            mediaSlot={mediaSlot}
          />
        </section>
      ) : visitor ? (
        <FilmSignIn back={titlePath(page.id, page.kind)} kind={page.kind} />
      ) : (
        <FilmActionStatus notice={notice} refusal={refusal} kind={page.kind} />
      )}
      {shortcuts}
    </>
  )
}

/** Her part: what she does most with the film, then what the app knows she did with it. */
function ViewerPart({
  address,
  page,
  viewer,
  notice,
  refusal,
  undoUntil,
  vote,
  coverSheet,
  mediaSlot,
  shortcuts,
}: {
  mediaSlot: MediaSlot
  shortcuts: ReactNode
  address?: string
  page: FilmPage
  viewer: FilmPageViewer
  notice?: FilmNotice
  refusal?: FilmRefusal
  undoUntil?: number
  vote: string | null
  coverSheet: boolean
}) {
  // On a show, her progress says what she watched, beside the seasons.
  const facts = viewerFacts(
    page.kind === 'show' ? { ...viewer, seen: null } : viewer,
  )
  return (
    <section
      aria-label={page.kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-5"
    >
      {address ? (
        <>
          <FilmPageActions
            key={page.id}
            page={page}
            address={address}
            mediaSlot={mediaSlot}
            notice={notice}
            refusal={refusal}
            undoUntil={undoUntil}
          />
          {shortcuts}
        </>
      ) : (
        <FilmActions
          title={page.title}
          film={page.id}
          viewer={viewer}
          kind={page.kind}
          notice={notice}
          vote={vote}
          coverSheet={coverSheet}
          status={
            <>
              <FilmActionStatus
                notice={notice}
                refusal={refusal}
                kind={page.kind}
              />
              {shortcuts}
            </>
          }
        />
      )}
      <ViewerFacts facts={facts} />
      <Reviews statements={viewer.statements} />
    </section>
  )
}

function ViewerFacts({ facts }: { facts: readonly string[] }) {
  if (facts.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5 text-body-m">
      {facts.map((fact) => (
        <li key={fact} className="flex gap-2">
          <span
            aria-hidden="true"
            className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-line-strong"
          />
          {fact}
        </li>
      ))}
    </ul>
  )
}

/** Her reviews from the Letterboxd, each as her own text, without quotes around it (#930). */
function Reviews({ statements }: { statements: FilmPageViewer['statements'] }) {
  const reviews = statements.filter((s) => s.kind === 'review')
  if (reviews.length === 0) return null
  return (
    <section aria-label={FILM_PAGE.review} className="flex flex-col gap-2">
      <h2 className="text-title-s">{FILM_PAGE.review}</h2>
      {reviews.map((review) => (
        <blockquote
          key={review.id}
          className="max-w-[65ch] rounded-md bg-sunken px-3.5 py-3 text-body-m whitespace-pre-line text-pretty"
        >
          {review.text}
        </blockquote>
      ))}
    </section>
  )
}

function Line({ line }: { line: FilmPageViewer['lines'][number] }) {
  return (
    <EvidenceLine
      strength={line.strength}
      against={line.against}
      source={ownSourceText(line.source)}
      details={line.details}
      sourceText={ownSourceText}
    >
      {line.text}
    </EvidenceLine>
  )
}

const lineKey = (line: FilmPageViewer['lines'][number]) =>
  `${line.text}:${line.source ?? ''}`

/** "Por que": her Nota prevista with how many back it, and every Evidência line, grouped by elo (#1591): the
 * lines through no elo first, then "Elenco · 2" and the others, each folding its rest in a `<details>` that opens without
 * JavaScript (#1086): every line is still there, as "Página do filme" (#472) asks. */
function WhyLines({
  viewer,
  breakdown,
}: {
  viewer: FilmPageViewer
  /** How her Nota prevista came about (#2153), from the page's view model. */
  breakdown?: PredictionBreakdownView
}) {
  const id = useId()
  const { lines } = viewer
  const title = whyTitle(viewer)
  // Where the page explains it from the names (the Cartaz, the Link da
  // Sessão), the fold would say it twice.
  const explained = usePredictionBreakdownLoader() !== null
  return (
    <section
      id={SECTION_IDS.why}
      aria-labelledby={id}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-title-m">
          {title}
        </h2>
        {viewer.predicted && (
          <p className="text-caption text-fg-2">
            {FILM_PAGE.predicted(
              viewer.predicted.text,
              viewer.predicted.raters,
              viewer.predicted.confidence,
            )}
          </p>
        )}
      </div>
      {breakdown && !explained && <TitleBreakdown breakdown={breakdown} />}
      {lines.length > 0 && (
        <>
          <EvidenceKey />
          <EloGroups
            lines={lines}
            label={title}
            render={(line) => <Line key={lineKey(line)} line={line} />}
          />
        </>
      )}
    </section>
  )
}

/** "Como chegamos nisso" under her Nota prevista, folded (#2153): the
 * sentences the phone and the TV say too. */
function TitleBreakdown({ breakdown }: { breakdown: PredictionBreakdownView }) {
  return (
    <details className="group text-evidence">
      <summary className="cursor-pointer text-meta text-fg-2">
        {BREAKDOWN.title}
      </summary>
      <ul className="mt-xs flex flex-col gap-xs border-l-2 border-rule pl-md tabular-nums">
        {breakdownLines(breakdown).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  )
}

/** The films of a series or a TMDB collection, in release order. */
function RelatedFilms({
  heading,
  films,
}: {
  heading: string
  films: ReadonlyArray<RelatedFilm & { readonly current?: boolean }>
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ol className="flex flex-col">
        {films.map((film, n) => {
          const label = `${film.title}${film.year ? ` (${film.year})` : ''}`
          return (
            <li
              key={film.id}
              className="flex min-h-11 items-center gap-3 border-b border-line last:border-b-0"
            >
              <span className="w-5 shrink-0 text-caption text-fg-2 tabular-nums">
                {n + 1}
              </span>
              {film.current ? (
                <span aria-current="page" className="text-control-m">
                  {label}
                </span>
              ) : (
                <AppLink
                  href={titlePath(film.id, 'film')}
                  className="flex min-h-11 flex-1 items-center text-body-m text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
                >
                  {label}
                </AppLink>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Awards and curated lists, or the critics' score; nothing when the film has none. */
function Lines({
  heading,
  lines,
}: {
  heading: string
  lines: readonly string[]
}) {
  const id = useId()
  if (lines.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ul className="flex flex-col gap-1 text-body-m">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}

/** The page while it loads (#990): its head, the first button, her actions (the page's row, or the sheet's
 * buttons and the Nota's ten cells) and a section, in their sizes, so nothing jumps when the film lands. */
function FilmViewSkeleton({ paged = false }: { paged?: boolean }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-8 font-ui">
      <p className="sr-only" role="status">
        {FILM_PAGE.loading}
      </p>
      <FilmHeaderSkeleton />
      <div aria-hidden="true" className="@container flex flex-col gap-3">
        <Skeleton shape="md" className={paged ? 'h-11 min-[560px]:max-w-88' : 'h-11'} />
        {paged ? (
          <div className="grid grid-cols-4 gap-1">
            {Array.from({ length: 4 }, (_, n) => (
              <Skeleton shape="md" key={n} className="h-14" />
            ))}
          </div>
        ) : (
          <>
            <Skeleton shape="md" className="h-11" />
            <Skeleton shape="md" className="h-11" />
            <SkeletonText width="5rem" className="mt-2 text-title-s" />
            <div className="grid grid-cols-5 gap-1.5 @min-[32rem]:grid-cols-10">
              {Array.from({ length: 10 }, (_, n) => (
                <Skeleton shape="md" key={n} className="h-11" />
              ))}
            </div>
          </>
        )}
      </div>
      <div aria-hidden="true">
        <SkeletonText width="40%" className="text-title-m" />
        <SkeletonText width="100%" className="mt-3 text-body-m" />
        <SkeletonText width="85%" className="text-body-m" />
      </div>
    </div>
  )
}

// The Galeria's film sheet (#990): a tap on a poster opens the film's page over the grid, the same `FilmView` as
// `/filme/<id>`, in the design system's `tall` sheet (85% of a phone's screen; a panel on the right from 900px, the
// grid in view; #1342). While it reads, the page's skeleton. Its actions post as on the page, and an answer that
// comes back to the film's page stays in the sheet: the sheet reads the film again and says what was done. An answer
// that goes elsewhere (the Diário, a new Sessão) goes there. The film's own page, read ahead when "Abrir página" came
// into view (`client-links.ts`), is read again after each answer, so it opens with what the sheet just did (#1039). A
// name in it leads to `/nome/<QID>`, and Back opens the sheet again on the same film (#1534, `film-sheet-back.ts`).
// Before the JavaScript the poster is a link to the page.

type After = Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>

type FilmSheetState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; data: FilmViewData }

declare module '@tanstack/react-router' {
  interface HistoryState {
    playingPage?: string
  }
}

// Mask the existing route with the title's canonical URL. The sheet already
// renders FilmView. Keeping its tree alive preserves the media element and
// any in-flight resolver. A reload opens the canonical page.
function usePlayingPage(id: string, close: () => void) {
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const expanded = useSyncExternalStore(
    (notify) => router?.subscribe('onResolved', notify) ?? (() => {}),
    () => router?.state.location.state.playingPage === id,
    () => false,
  )
  useEffect(() => {
    if (expanded)
      document
        .querySelector(
          'dialog[data-size="page"][open] [data-playing] > :first-child',
        )
        ?.scrollIntoView({ block: 'center' })
  }, [expanded])
  function open(event: PageClick<HTMLAnchorElement>) {
    if (
      !router ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      !event.currentTarget.closest('dialog')?.querySelector('[data-playing]')
    )
      return false
    event.preventDefault()
    void router.navigate({
      to: '.',
      search: true,
      params: true,
      state: (prev) => ({ ...prev, playingPage: id }),
      mask: { to: event.currentTarget.pathname, unmaskOnReload: true },
      resetScroll: false,
    })
    return true
  }
  return {
    expanded,
    open,
    close: expanded ? () => router?.history.back() : close,
  }
}

/** The sheet over the Galeria, as `state` has the film. */
function FilmViewSheet({
  id,
  kind = 'film',
  open,
  onClose,
  state,
  after = {},
}: {
  id: string
  kind?: 'film' | 'show'
  open: boolean
  onClose: () => void
  state: FilmSheetState
  /** What the last action did. */
  after?: After
}) {
  const page = state.status === 'ready' ? state.data.page : null
  const shown = page !== null && page !== 'unknown' ? page.kind : kind
  const playback = usePlayingPage(id, onClose)
  return (
    <Sheet
      open={open}
      onClose={playback.close}
      size={playback.expanded ? 'page' : 'tall'}
      title={FILM_PAGE.sheetTitle[shown]}
      action={
        !playback.expanded && (
          <AppLink
            onClick={playback.open}
            href={titlePath(id, shown)}
            className={buttonClass({ variant: 'quiet', className: 'mr-1' })}
          >
            {FILM_PAGE.openPage}
          </AppLink>
        )
      }
    >
      <div ref={nameClicks(() => ({ film: id }))}>
        <SheetContent state={state} after={after} />
      </div>
    </Sheet>
  )
}

/** What the sheet holds: the film, the skeleton while it comes, or why there is none. */
function SheetContent({
  state,
  after,
}: {
  state: FilmSheetState
  after: After
}) {
  // Over an open page a visitor reads (#2061): Entrar where her part would be.
  const visitor = useVisitorSignIn() !== null
  if (state.status === 'loading') return <FilmViewSkeleton />
  const page = state.status === 'ready' ? state.data.page : null
  if (page === null || page === 'unknown' || state.status !== 'ready')
    return <NoFilm unknown={page === 'unknown'} />
  return (
    <FilmView
      page={page}
      view={state.data.view}
      heading="h2"
      visitor={visitor}
      coverSheet
      {...after}
    />
  )
}

/** The film the Catálogo does not know, or that could not be read. */
function NoFilm({ unknown }: { unknown: boolean }) {
  return (
    <EmptyState
      icon={unknown ? 'film' : 'alert'}
      title={unknown ? FILM_PAGE.unknown.title : FILM_PAGE.unavailableTitle}
    >
      {unknown ? FILM_PAGE.unknown.lead : FILM_PAGE.unavailable}
    </EmptyState>
  )
}

/** The routes of a title's own page, whose read-ahead an action in the sheet makes old. */
const TITLE_ROUTES: ReadonlySet<string> = new Set(['/filme/$id/', '/serie/$id'])

/** What an action in a film's sheet does with its answer: one that comes back to the film stays in the sheet (`after`),
 * which reads the film again, and so does the film's own page when it opens next; the poster under the sheet says what she
 * just did (#1695). */
function useFilmAnswer(id: string) {
  // Neither in a story or a test that renders the sheet alone.
  const client = useContext(QueryClientContext)
  // None in a story or a test that renders the sheet alone.
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const [after, setAfter] = useState<After>({})
  const onAnswer = (to: string) => {
    const answer = answerOf(to, id)
    if (answer === null) return false
    setAfter(answer)
    void client?.invalidateQueries({ queryKey: filmViewQuery(id).queryKey })
    if (client) void stampPoster(client, id)
    void router?.invalidate({
      filter: (match) =>
        match.routeId === '/explorar' ||
        (TITLE_ROUTES.has(match.routeId) &&
          (match.params as { id?: string }).id === id),
    })
    return true
  }
  return { after, onAnswer }
}

/** The sheet of film `id`, read by its query; an action's answer that comes back to the film stays here. */
export function GalleryFilmSheet({
  id,
  kind,
  onClose,
}: {
  id: string
  kind?: 'film' | 'show'
  onClose: () => void
}) {
  const query = useQuery(filmViewQuery(id))
  const { after, onAnswer } = useFilmAnswer(id)
  const state: FilmSheetState = query.isPending
    ? { status: 'loading' }
    : query.isError
      ? { status: 'failed' }
      : { status: 'ready', data: query.data }
  return (
    <PostAnswers onAnswer={onAnswer}>
      <FilmViewSheet
        id={id}
        kind={kind}
        open
        onClose={onClose}
        state={state}
        after={after}
      />
    </PostAnswers>
  )
}

// The name page (#474), `/nome/<id>`: a director's, writer's or actor's films, newest first or, by the switch, the most
// voted first: one list, each film once with its roles (#1232). Each film links to its page (`/filme/<id>`) and carries the
// Dono's Nota or Já visto. What she said of the name shows above, and her elo weight on a role of it (#1300) only when it
// changes the name's films for her, saying how (#1598), one short line per elo with "Mudar" on the box's heading, so the
// films start higher (#1654). "Nova Sessão com <nome>" opens the new Sessão with the name in "Com" (#650, #930), and the
// IMDb reads as on the film page and the Cartaz: "7,4 IMDb · 28 mil votos". Redrawn on the design system in #992: the Sessão
// is the screen's one red button, the order a segmented control, and each film a row the whole width. Since #1368 each role
// opens as a shelf of its 6 newest films, with posters, and the one list of them all is folded under "Todos os N filmes",
// which a role's "Ver todos" opens. Since #1536 the name opens with her photo from TMDB (her initials without one), her
// birth and the first lines of her biography, the English one marked `lang="en"`. Anyone opens it (#1633), as the film's
// page (#1175): a guest of the Link da Sessão taps a name in a film's sheet and reads the Catálogo's part, with no Dono
// data, no "Nova Sessão com" and no way back into the app; from a vote's card, the way back is "Voltar à votação" (#1585),
// and Back comes to that card.

/** The fold of the whole list, which "Ver todos" opens. */
const ALL_ID = 'todos-os-filmes'

type Covers = Readonly<Record<string, string | null>>

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-2 pb-10 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

/** The page, or the block that says the engine failed (`null`). */
export function NameScreen({
  page,
  covers = {},
  visitor = false,
}: {
  page: NamePage | null
  /** The shelves' posters by film id (#1368). */
  covers?: Covers
  /** Nobody is logged in (#1633): the Catálogo's part, with no Sessão to open and no way back into the app. */
  visitor?: boolean
}) {
  return (
    <Page>
      {page === null ? (
        <div role="alert">
          <EmptyState icon="alert" title={NAME_PAGE.unavailableTitle}>
            {NAME_PAGE.unavailable}
          </EmptyState>
        </div>
      ) : (
        <NameBody page={page} covers={covers} visitor={visitor} />
      )}
    </Page>
  )
}

type Order = 'newest' | 'votes'

/** The head: the way back, the name and her roles, what TMDB says of her and, for a Dono, "Nova Sessão com" her. */
function NameHead({ page, visitor }: { page: NamePage; visitor: boolean }) {
  const roles = page.roles.map((role) => NAME_PAGE.roles[role.role])
  // From the film she came from, back to it (#1039).
  const back = useBack(BACK_TO_EXPLORE)
  // From a vote's card (#1585), the guest's too: back to that card.
  const vote = useVoteBack()
  return (
    <>
      <PageHeader
        title={page.name}
        lead={roles.length > 1 ? roles.join(' · ') : undefined}
        back={
          vote !== null
            ? { href: vote, label: FILM_PAGE.backToVote }
            : visitor
              ? undefined
              : back
        }
      />
      <PersonPart name={page.name} person={page.person} />
      {!visitor && (
        <AppLink
          href={`/sessoes/nova?com=${encodeURIComponent(page.id)}`}
          className={buttonClass({ size: 'lg', className: PAGE_ACTION })}
        >
          {NAME_PAGE.newSession(page.name)}
        </AppLink>
      )}
    </>
  )
}

function NameBody({
  page,
  covers,
  visitor,
}: {
  page: NamePage
  covers: Covers
  visitor: boolean
}) {
  const [order, setOrder] = useState<Order>('newest')
  const [all, setAll] = useState(false)
  const films = filmsOf(page)
  return (
    <>
      <NameHead page={page} visitor={visitor} />
      {page.viewer && <NamePageViewerPart page={page} viewer={page.viewer} />}
      {page.roles.map((role) => (
        <RoleShelf
          key={role.role}
          role={role}
          covers={covers}
          onAll={() => setAll(true)}
        />
      ))}
      <details
        id={ALL_ID}
        open={all}
        onToggle={(event) => setAll(event.currentTarget.open)}
        className="group scroll-mt-6"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-sm text-control-m text-fg focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
          <Icon
            name="chevronRight"
            size={20}
            className="shrink-0 text-fg-2 transition-transform duration-(--duration-state) group-open:rotate-90"
          />
          {NAME_PAGE.all(films.length)}
        </summary>
        <div className="flex flex-col gap-4 pt-3">
          <Segmented
            label={NAME_PAGE.order}
            value={order}
            onChange={setOrder}
            options={[
              { value: 'newest', label: NAME_PAGE.newest },
              { value: 'votes', label: NAME_PAGE.byVotes },
            ]}
          />
          <FilmsSection
            films={films}
            withRoles={page.roles.length > 1}
            byVotes={order === 'votes'}
          />
        </div>
      </details>
    </>
  )
}

/** "3 de novembro de 1971", of "1971-11-03". */
const birthday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** The photo, or the initials, beside the birth line and the first lines of the biography (#1536). Without anything from
 * TMDB, the initials alone. */
function PersonPart({
  name,
  person,
}: {
  name: string
  person: NamePerson | null
}) {
  const born =
    person !== null &&
    (person.birthday !== null || person.placeOfBirth !== null)
      ? NAME_PAGE.born(
          person.birthday === null ? null : birthday(person.birthday),
          person.placeOfBirth,
        )
      : null
  const face = 'size-24 shrink-0 rounded-full border border-line'
  return (
    <section aria-label={NAME_PAGE.about} className="flex items-start gap-4">
      {person?.photo ? (
        <img
          src={person.photo}
          alt={NAME_PAGE.photo(name)}
          width={96}
          height={96}
          loading="lazy"
          className={`${face} bg-sunken object-cover`}
        />
      ) : (
        <span
          aria-hidden="true"
          data-initials=""
          className={`${face} inline-flex items-center justify-center bg-sunken text-title-m text-fg-2 font-stretch-condensed`}
        >
          {initialsOf(name)}
        </span>
      )}
      {(born !== null || person?.biography) && (
        <div className="flex min-w-0 flex-col gap-1">
          {born !== null && <p className="text-body-m text-fg">{born}</p>}
          {person?.biography && (
            <p
              lang={person.biography.language}
              className="line-clamp-5 max-w-[60ch] text-body-m text-pretty text-fg-2"
            >
              {person.biography.text}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

/** Her Declarados on the name, and her elo weight on each of its roles that changes its films for her (#1300, #1598): a role
 * she rated a film of the name in, said with how the weight moves her Nota. A weight on a role she rated nothing in changes
 * nothing here, and is not said. */
function NamePageViewerPart({
  page,
  viewer,
}: {
  page: NamePage
  viewer: NamePageViewer
}) {
  const weights = viewer.links.flatMap(({ role, factor }) => {
    const rated =
      page.roles
        .find((r) => r.role === role)
        ?.films.filter((f) => f.viewer?.rating != null).length ?? 0
    return rated === 0 ? [] : [NAME_PAGE.weightLine(role, rated, factor)]
  })
  if (viewer.statements.length === 0 && weights.length === 0) return null
  return (
    <section
      aria-label={NAME_PAGE.you}
      className="flex flex-col gap-1 rounded-md border border-line bg-raised px-4 py-2.5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-overline text-fg-2 uppercase">{NAME_PAGE.you}</h2>
        {weights.length > 0 && (
          <AppLink
            href={CHOICE_PATH}
            aria-label={NAME_PAGE.changeLinksLabel}
            className="text-body-m text-brand-ink underline underline-offset-2"
          >
            {NAME_PAGE.changeLinks}
          </AppLink>
        )}
      </div>
      {viewer.statements.length > 0 && (
        <ul aria-label={NAME_PAGE.you} className="flex flex-col gap-1">
          {viewer.statements.map((s) => (
            <li key={`${s.date} ${s.text}`} className="text-body-m">
              {NAME_PAGE.statement(s.text)}
            </li>
          ))}
        </ul>
      )}
      {weights.map((line) => (
        <p key={line} className="text-body-m text-fg-2">
          {line}
        </p>
      ))}
    </section>
  )
}

/** A role's shelf: its newest films as posters, the year under each, and
 * "Ver todos" when it has more, which opens the whole list. */
function RoleShelf({
  role,
  covers,
  onAll,
}: {
  role: NamePage['roles'][number]
  covers: Covers
  onAll: () => void
}) {
  return (
    <ShelfRow
      title={NAME_PAGE.roles[role.role]}
      aside={
        hasMore(role) && (
          <AppLink
            href={`#${ALL_ID}`}
            onClick={onAll}
            aria-label={NAME_PAGE.seeAllLabel(NAME_PAGE.roles[role.role])}
            className="inline-flex min-h-11 items-center px-2 text-control-s text-fg-2 underline underline-offset-4 hover:text-fg"
          >
            {NAME_PAGE.seeAll}
          </AppLink>
        )
      }
    >
      {shelfOf(role).map((film) => (
        <ShelfItem key={film.id}>
          <RoleCard film={film} poster={covers[film.id] ?? null} />
        </ShelfItem>
      ))}
    </ShelfRow>
  )
}

/** A film of a role's shelf on the one title card (#2718). */
function RoleCard({ film, poster }: { film: NameFilm; poster: string | null }) {
  const seen: SeenMark | null =
    film.viewer?.rating ?? (film.viewer?.seen ? 'seen' : null)
  const card = {
    id: film.id,
    title: film.title,
    year: film.year,
    poster,
    imdbRating: film.imdbRating,
    seen,
  }
  return (
    <AppLink
      href={`/filme/${film.id}`}
      aria-label={cardLabel(card)}
      className={CARD_LINK}
    >
      <FinderCard film={card} />
    </AppLink>
  )
}

/** A film of the name with every role she has on it. */
interface FilmRoles {
  readonly film: NameFilm
  readonly roles: ReadonlyArray<{ role: NameRole; billing: number | null }>
}

/** The newest first, films without a year last; the most voted, then the
 * id, tie: the engine's order of each role, over all of them. */
const newestFirst = (a: NameFilm, b: NameFilm) =>
  (a.year === null ? 1 : 0) - (b.year === null ? 1 : 0) ||
  (b.year ?? 0) - (a.year ?? 0) ||
  b.votes - a.votes ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Each film once, with its roles in the page's order (#1232). */
function filmsOf(page: NamePage): FilmRoles[] {
  const byId = new Map<string, FilmRoles>()
  for (const { role, films } of page.roles)
    for (const film of films) {
      const roles = byId.get(film.id)?.roles ?? []
      byId.set(film.id, {
        film,
        roles: [...roles, { role, billing: film.billing }],
      })
    }
  return [...byId.values()].toSorted((a, b) => newestFirst(a.film, b.film))
}

function FilmsSection({
  films,
  withRoles,
  byVotes,
}: {
  films: readonly FilmRoles[]
  withRoles: boolean
  byVotes: boolean
}) {
  const shown = byVotes
    ? films.toSorted((a, b) => b.film.votes - a.film.votes)
    : films
  return (
    <section aria-label={NAME_PAGE.films} className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2 px-1">
        <h2 className="text-title-m">{NAME_PAGE.films}</h2>
        <span className="text-caption text-fg-2 tabular-nums">
          {NAME_PAGE.count(films.length)}
        </span>
      </div>
      <ul className="overflow-hidden rounded-md border border-line bg-raised">
        {shown.map((entry) => (
          <FilmRow key={entry.film.id} entry={entry} withRoles={withRoles} />
        ))}
      </ul>
    </section>
  )
}

/** "Direção, roteiro e 3º no elenco". */
const rolesText = (roles: FilmRoles['roles']) =>
  NAME_PAGE.rolesLine(
    roles.map(({ role, billing }) =>
      billing === null
        ? NAME_PAGE.roles[role].toLowerCase()
        : NAME_PAGE.billing(billing),
    ),
  )

/** A row the whole width: the title links to the film's page, the original under it, then her roles on it (when she has more
 * than one on the page), the year, the IMDb, the billing and the Dono's mark. */
function FilmRow({
  entry: { film, roles },
  withRoles,
}: {
  entry: FilmRoles
  withRoles: boolean
}) {
  const details = [
    ...(film.year ? [String(film.year)] : []),
    BILLBOARD.card.imdb(film.imdbRatingText, film.votesText),
    ...(!withRoles && film.billing ? [NAME_PAGE.billing(film.billing)] : []),
    ...markOf(film.viewer),
  ]
  return (
    <li className="relative flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors duration-(--duration-state) not-first:border-t not-first:border-line has-[a:hover]:bg-sunken">
      <span className="flex min-w-0 flex-1 flex-col">
        <AppLink
          href={`/filme/${film.id}`}
          className="text-title-s text-fg no-underline font-stretch-semi-condensed after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-ink"
        >
          {film.title}
        </AppLink>
        {film.originalTitle && (
          <span className="text-caption text-fg-2 italic">
            {film.originalTitle}
          </span>
        )}
        {withRoles && (
          <span className="mt-0.5 text-caption text-fg">
            {rolesText(roles)}
          </span>
        )}
        <span className="mt-0.5 text-caption text-fg-2 tabular-nums">
          {details.join(' · ')}
        </span>
      </span>
      <Icon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
    </li>
  )
}

function markOf(viewer: NameFilm['viewer']): string[] {
  if (viewer?.rating) return [NAME_PAGE.rated(viewer.rating)]
  return viewer?.seen ? [NAME_PAGE.seen] : []
}

/** The 404 of `/nome/<id>`: no name of the Catálogo has the id. */
export function UnknownName() {
  const { unknown } = NAME_PAGE
  return (
    <Page>
      <EmptyState
        icon="search"
        title={unknown.title}
        action={
          <AppLink
            href="/explorar"
            className={buttonClass({ variant: 'secondary' })}
          >
            {unknown.home}
          </AppLink>
        }
      >
        {unknown.lead}
      </EmptyState>
    </Page>
  )
}

// The film page (#472), `/filme/<id>`, and a Série de TV's (#529), `/serie/<id>`: the room's canvas around `FilmView`
// (#990), the same view the Galeria's sheet shows. The column is the phone's first, 16px gutters, the wide one from 900px
// (#1290), and keeps the tab bar's room at the foot. Over it, the way back: to the page she came from in the app (the
// Galeria, the Cartaz, a search), else to Explorar (#1039). Anyone opens it (#1175): a visitor reads the Catálogo's part in
// the outside shell, with no way back into the app. Opened from a vote's card, the way back is "Voltar à votação", to that
// card (#1585), for a guest too, and the velvet of her part says it too (#1648). An action that comes back to the page
// stamps the film's poster in the Explorar she came from (#1695), which then reads no page again.

const MAIN =
  'mx-auto flex w-full max-w-page flex-col bg-canvas px-4 pt-2 pb-tab-room font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-6'

type FilmScreenProps = {
  page: FilmPage | null
  notice?: FilmNotice
  refusal?: FilmRefusal
  /** When Não vi's "Desfazer" stops (epoch ms, #2029). */
  undoUntil?: number
  /** The title page's view model (#2153). */
  view?: TitlePage | null
  done?: ShowDone
  /** The page's whole address, for its share button (#1175). */
  address?: string
  /** Nobody is logged in (#1175): the Catálogo's part, with the way in, and no way back into the app. */
  visitor?: boolean
}

/** The page, or the block that says the engine failed (`null`), with what the last action did (`notice`) or why not
 * (`refusal`); its `view` gives Onde assistir, Amigos que viram and the Listas, each when read. A show's page (#529) takes what its last marking did (`done`). */
export function FilmScreen({
  page,
  notice,
  refusal,
  undoUntil,
  view = null,
  done,
  address,
  visitor = false,
}: FilmScreenProps) {
  const back = useBack(BACK_TO_EXPLORE)
  // Opened from a vote's card (#1585), the guest's too: back to that card.
  const vote = useVoteBack()
  const stamp = useStampOnAnswer(page?.id)
  return (
    <PostAnswers onAnswer={stamp}>
      <main className={MAIN}>
        {vote !== null ? (
          <ScreenBackLink back={{ href: vote, label: FILM_PAGE.backToVote }} />
        ) : (
          !visitor && <ScreenBackLink back={back} />
        )}
        {page === null ? (
          <div className="py-10">
            <EmptyState icon="alert" title={FILM_PAGE.unavailableTitle}>
              {FILM_PAGE.unavailable}
            </EmptyState>
          </div>
        ) : (
          <FilmView
            page={page}
            view={view}
            notice={notice}
            refusal={refusal}
            undoUntil={undoUntil}
            done={done}
            address={address}
            visitor={visitor}
            vote={vote}
          />
        )}
      </main>
    </PostAnswers>
  )
}

/** An action's answer on title `id`'s page: the page goes to it as always and, when it comes back to the title, the title's
 * poster in the Galerias the app holds says what she just did (#1695). */
function useStampOnAnswer(id: string | undefined) {
  // None in a story or a test that renders the page alone.
  const client = useContext(QueryClientContext)
  return (to: string) =>
    client !== undefined && id !== undefined && answerOf(to, id) !== null
      ? () => void stampPoster(client, id)
      : false
}

/** The page while its film loads (#990). */
export function FilmScreenSkeleton({ visitor = false }: { visitor?: boolean }) {
  return (
    <main className={MAIN}>
      {!visitor && <ScreenBackLink back={BACK_TO_EXPLORE} />}
      <FilmViewSkeleton paged />
    </main>
  )
}

/** The 404 of `/filme/<id>`: the Catálogo has no such film. */
export function UnknownFilm() {
  const { unknown } = FILM_PAGE
  return (
    <main className={`${MAIN} py-10`}>
      <EmptyState
        icon="film"
        title={unknown.title}
        titleAs="h1"
        action={
          <AppLink href="/" className={buttonClass()}>
            {unknown.home}
          </AppLink>
        }
      >
        {unknown.lead}
      </EmptyState>
    </main>
  )
}

// The film's trailer played in place (#636): a button, "Ver o trailer", that only when tapped swaps in YouTube's
// player from the nocookie host, playing at once (the tap is the gesture). Nothing of YouTube loads before it: no
// thumbnail, no script. Fechar or Esc takes the player out and gives the focus back to the button; Esc there never
// closes the sheet around it. "Abrir no YouTube" stays as a small link. Where no frame may load (`inPlace` false: the
// MCP Apps view) or the address is not a YouTube video, it is that link only.

const TRAILER = {
  /** The button that loads the player. */
  play: 'Ver o trailer',
  /** Its name, for a screen reader: the film's. */
  playLabel: (title: string) => `Ver o trailer de ${title}`,
  /** The player's frame, for a screen reader. */
  frame: (title: string) => `Trailer de ${title}`,
  close: 'Fechar o trailer',
  closeLabel: (title: string) => `Fechar o trailer de ${title}`,
  /** The small link out, beside the button and the player. */
  youtube: 'Abrir no YouTube',
} as const

const EMBED = 'https://www.youtube-nocookie.com/embed/'

const ID = /^[\w-]+$/u

/** The video of a YouTube watch link (the engine's, #289); `null` for any other address. */
function youtubeId(trailer: string): string | null {
  let url: URL
  try {
    url = new URL(trailer)
  } catch {
    return null
  }
  const id = url.searchParams.get('v')
  return /(^|\.)youtube\.com$/u.test(url.hostname) && id && ID.test(id)
    ? id
    : null
}

function YoutubeLink({ trailer }: { trailer: string }) {
  return (
    <AppLink
      href={trailer}
      target="_blank"
      rel="noopener noreferrer"
      className={formButtonClass({ variant: 'link' })}
    >
      {TRAILER.youtube}
    </AppLink>
  )
}

type TrailerPlayerProps = {
  /** The YouTube watch link. */
  trailer: string
  /** The film's title, which the button and the player name. */
  title: string
  inPlace?: boolean
}

export function TrailerPlayer({
  trailer,
  title,
  inPlace = true,
}: TrailerPlayerProps) {
  const [playing, setPlaying] = useState(false)
  // Closing gives the focus back to the button, never on the first render.
  const [closed, setClosed] = useState(false)
  const id = inPlace ? youtubeId(trailer) : null
  if (id === null) return <YoutubeLink trailer={trailer} />
  const close = () => {
    setPlaying(false)
    setClosed(true)
  }
  if (!playing)
    return (
      <div className="flex flex-wrap items-center gap-x-lg">
        <button
          type="button"
          aria-label={TRAILER.playLabel(title)}
          ref={(button) => {
            if (closed) button?.focus()
          }}
          onClick={() => setPlaying(true)}
          className={formButtonClass({ variant: 'option' })}
        >
          <PlayIcon />
          {TRAILER.play}
        </button>
        <YoutubeLink trailer={trailer} />
      </div>
    )
  return (
    <PlayingTrailer id={id} title={title} trailer={trailer} close={close} />
  )
}

function PlayingTrailer({
  id,
  title,
  trailer,
  close,
}: TrailerPlayerProps & { id: string; close: () => void }) {
  return (
    <div
      className="flex flex-col gap-xs"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <iframe
        src={`${EMBED}${id}?autoplay=1`}
        title={TRAILER.frame(title)}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        // YouTube refuses to play an embed that sends no referrer.
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full rounded-panel border-0 bg-case"
      />
      <div className="flex flex-wrap items-center gap-x-lg">
        <button
          type="button"
          aria-label={TRAILER.closeLabel(title)}
          ref={(button) => button?.focus()}
          onClick={close}
          className={formButtonClass({ variant: 'option' })}
        >
          <InlineIcon name="close" className="size-[18px]" />
          {TRAILER.close}
        </button>
        <YoutubeLink trailer={trailer} />
      </div>
    </div>
  )
}

// The film's sheet opened from a Session (#1534): the whole film page, the same `FilmView` as `/filme/<id>` and the
// Galeria's sheet, never weaker than it. Over it, right under the head, the night's actions (`actions`: the swipe's
// Votos and reveria, the ranking's moves, the Cartaz's marks); after "Por que", "Fatos de cada um", one tab per
// Presente with every line of that person's Evidência about the film and her Nota prevista. A screen opens it on that
// section with `section: 'people'` (the Cartaz's "Fatos de cada um").
//
// The people are whom the Session's sheet names (`presentes`): the server sends a Presente her own, the Dono
// everyone's, so the Link shows only what it already did (#516). Where the screen is not the logged-in account's own
// (`own: false`: the Link, the swipe that goes around the sofa), the page's part of whoever is logged in stays out:
// her Nota and actions, Amigos que viram, the Listas.
//
// A name (an actor, the director) is a link to `/nome/<QID>`; tapping it keeps the sheet for Back
// (`film-sheet-back.ts`), with what the screen under it gives (`keep`).

/** The night's people and their part of the film. */
type SheetPresentes = {
  people: readonly BillboardPerson[]
  sheet: SheetData | null
  /** A guest's own line when nothing is known of her (#1100). */
  unknownTaste?: string
}

type SessionFilmSheetProps = {
  id: string
  kind?: 'film' | 'show'
  onClose: () => void
  presentes: SheetPresentes
  /** The night's actions, at the top. */
  actions?: ReactNode
  /** Opens on "Fatos de cada um". */
  section?: 'people'
  /** The logged-in account's own screen: her part of the page shows. */
  own?: boolean
  /** Dark in both themes, over the swipe's deck (#420). */
  dark?: boolean
  /** What the screen under the sheet keeps for Back from a name. */
  keep?: () => unknown
  /** The sheet is a vote's card (#1585): "Abrir página" leads to a page that says "Voltar à votação". */
  vote?: boolean
}

type SessionSheetState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; data: FilmViewData }

/** Where nothing provides a client (a story, a test), the sheet's own. */
let fallback: QueryClient | null = null

const fallbackClient = () =>
  (fallback ??= new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }))

/** The sheet, reading the film's page. */
export function SessionFilmSheet(props: SessionFilmSheetProps) {
  const client = useContext(QueryClientContext) ?? fallbackClient()
  const query = useQuery(filmViewQuery(props.id), client)
  const state: SessionSheetState = query.isPending
    ? { status: 'loading' }
    : query.isError
      ? { status: 'failed' }
      : { status: 'ready', data: query.data }
  if (props.own === false)
    return <SessionFilmSheetView {...props} state={state} />
  return <OwnSheet {...props} state={state} />
}

/** Her own screen: an action of hers that comes back to the film stays in
 * the sheet and says what it did, as in the Galeria's. */
function OwnSheet(props: SessionFilmSheetProps & { state: SessionSheetState }) {
  const { after, onAnswer } = useFilmAnswer(props.id)
  return (
    <PostAnswers onAnswer={onAnswer}>
      <SessionFilmSheetView {...props} after={after} />
    </PostAnswers>
  )
}

/** The sheet as `state` has the film. */
function SessionFilmSheetView({
  id,
  kind = 'film',
  onClose,
  presentes,
  actions,
  section,
  own = true,
  dark = false,
  keep,
  vote = false,
  state,
  after = {},
}: SessionFilmSheetProps & {
  state: SessionSheetState
  /** What her last action in the sheet did. */
  after?: Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>
}) {
  const page = state.status === 'ready' ? state.data.page : null
  const shown = page !== null && page !== 'unknown' ? page.kind : kind
  const ready = page !== null && page !== 'unknown'
  const playback = usePlayingPage(id, onClose)
  useOpenOn(section, ready)
  const top = <SheetTop actions={actions} film={ready ? page : null} />
  const people = <PresentesSection film={id} presentes={presentes} />
  // What Back from a name, or from the film's page, opens again (#1534, #1585).
  const kept = (): KeptSheet => ({
    film: id,
    ...(section && { section }),
    ...(keep && { state: keep() }),
    ...(vote && { vote: true }),
  })
  return (
    <Sheet
      open
      onClose={playback.close}
      size={playback.expanded ? 'page' : 'tall'}
      dark={dark}
      bridge
      title={FILM_PAGE.sheetTitle[shown]}
      action={
        !playback.expanded && (
          <OpenFilmPage
            expand={playback.open}
            id={id}
            shown={shown}
            vote={vote}
            kept={kept}
          />
        )
      }
    >
      <div className="flex flex-col gap-8 pb-lg" ref={nameClicks(kept)}>
        <SheetFilm
          state={state}
          own={own}
          session={{ top, people }}
          after={after}
        />
        <NotesOf film={id} />
      </div>
    </Sheet>
  )
}

function OpenFilmPage({
  expand,
  id,
  shown,
  vote,
  kept,
}: {
  id: string
  shown: Kind
  vote: boolean
  expand: (event: PageClick<HTMLAnchorElement>) => boolean
  kept: () => KeptSheet
}) {
  return (
    <AppLink
      href={titlePath(id, shown)}
      // From a vote, the card comes back with Back (#1585).
      onClick={(event) => {
        if (!expand(event) && vote) keepOnOpen(kept)(event)
      }}
      className={buttonClass({ variant: 'quiet', className: 'mr-1' })}
    >
      {FILM_PAGE.openPage}
    </AppLink>
  )
}

/** The page's view model as anyone reads it: Onde assistir and the
 * Catálogo's part, without what is the reader's own. */
const catalogPart = (view: TitlePage | null): TitlePage | null =>
  view && { id: view.id, about: view.about, watch: view.watch }

/** The film as `state` has it, with the night's `session` parts; while
 * it comes, or when there is none, the skeleton or why, and the parts. */
function SheetFilm({
  state,
  own,
  session,
  after,
}: {
  state: SessionSheetState
  own: boolean
  session: { top: ReactNode; people: ReactNode }
  after: Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>
}) {
  const page = state.status === 'ready' ? state.data.page : null
  if (state.status !== 'ready' || page === null || page === 'unknown')
    return (
      <>
        {state.status === 'loading' ? (
          <FilmViewSkeleton />
        ) : (
          <NoFilm unknown={page === 'unknown'} />
        )}
        {session.top}
        {session.people}
      </>
    )
  return (
    <FilmView
      page={own ? page : { ...page, viewer: null }}
      view={own ? state.data.view : catalogPart(state.data.view)}
      heading="h2"
      session={session}
      {...after}
    />
  )
}

/** Above the film: the marks the Cartaz gives, then the trailer, played in place as the swipe's sheet had it (#636); the
 * page keeps its link out, among the film elsewhere. */
function SheetTop({
  actions,
  film,
}: {
  actions?: ReactNode
  film: { trailer: string | null; title: string } | null
}) {
  const trailer = film?.trailer ?? null
  if (!actions && !trailer) return null
  return (
    <div className="flex flex-col gap-md">
      {actions}
      {film && trailer && (
        <TrailerPlayer trailer={trailer} title={film.title} />
      )}
    </div>
  )
}

/** No film to show: one the Catálogo does not know, or a failed read. */

/** The Notas de conteúdo (#639), where the screen gives a loader. */
function NotesOf({ film }: { film: string }) {
  const load = useContentNotesLoader()
  return load ? <ContentNotesSection film={film} load={load} /> : null
}

/** Opened on a section: scrolls to it once the page is in. */
function useOpenOn(section: 'people' | undefined, ready: boolean) {
  useEffect(() => {
    if (section !== 'people' || !ready) return
    // The sheet's body alone: a `scrollIntoView` took the header and its X off the top (#1590).
    const frame = requestAnimationFrame(() =>
      scrollSheetTo(document.getElementById(PEOPLE_SECTION_ID)),
    )
    return () => cancelAnimationFrame(frame)
  }, [section, ready])
}

/** The tab a sheet opens on: whoever looks, else the first. */
const firstOf = (people: readonly BillboardPerson[]) =>
  (people.find((p) => p.owner) ?? people[0])?.slug ?? null

/** "Fatos de cada um": one tab per Presente, each with her Nota prevista and every line of her Evidência, or that there is
 * no Fato. The arrows move between the tabs, as a tab list does. */
function PresentesSection({
  film,
  presentes,
}: {
  film: string
  presentes: SheetPresentes
}) {
  const { people, sheet } = presentes
  const heading = useId()
  const base = useId()
  const [on, setOn] = useState(() => firstOf(people))
  if (people.length === 0) return null
  const chosen = people.find((p) => p.slug === on) ?? people[0]!
  const move = (by: number) => {
    const at = people.findIndex((p) => p.slug === chosen.slug)
    const next = people[(at + by + people.length) % people.length]!
    setOn(next.slug)
    document.getElementById(`${base}-${next.slug}`)?.focus()
  }
  return (
    <section
      id={PEOPLE_SECTION_ID}
      aria-labelledby={heading}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <h2 id={heading} className="text-title-m">
        {SESSION_SHEET.people}
      </h2>
      {sheet?.cautiousBetReason && (
        <p className="text-evidence text-ink-2">{sheet.cautiousBetReason}</p>
      )}
      {people.length > 1 && (
        <div
          role="tablist"
          aria-label={SESSION_SHEET.tabs}
          className="flex flex-wrap gap-1 rounded-md bg-sunken p-1"
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') move(1)
            else if (event.key === 'ArrowLeft') move(-1)
            else return
            event.preventDefault()
          }}
        >
          {people.map((person) => {
            const selected = person.slug === chosen.slug
            return (
              <button
                key={person.slug}
                id={`${base}-${person.slug}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${base}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setOn(person.slug)}
                className={cx(
                  'flex min-h-touch flex-1 items-center justify-center rounded-sm px-3 text-control-s transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
                  selected
                    ? 'bg-lifted font-bold text-fg'
                    : 'text-fg-2 hover:text-fg',
                )}
              >
                {person.label}
              </button>
            )
          })}
        </div>
      )}
      <div
        id={`${base}-panel`}
        {...(people.length > 1 && {
          role: 'tabpanel',
          'aria-labelledby': `${base}-${chosen.slug}`,
        })}
        className="flex flex-col gap-3"
      >
        <PersonFacts
          film={film}
          person={chosen}
          sheet={sheet}
          unknownTaste={presentes.unknownTaste}
        />
      </div>
    </section>
  )
}

/** One Presente's part: her Nota prevista, then each line of hers, the
 * strongest first, as the Session gave them, grouped by elo (#1591). */
function PersonFacts({
  film,
  person,
  sheet,
  unknownTaste,
}: {
  film: string
  person: BillboardPerson
  sheet: SheetData | null
  unknownTaste: string | undefined
}) {
  const lines = (sheet?.lines ?? []).filter((line) =>
    line.people.includes(person.slug),
  )
  const ratings = (sheet?.predictedRatings ?? []).filter(
    (p) => p.person === person.slug,
  )
  const without = sheet?.withoutFact.includes(person.slug) ?? false
  // Her own name before each line says nothing in her own tab.
  const unnamed = new Map<string, BillboardPerson>()
  if (lines.length === 0 && ratings.length === 0 && !without)
    return <p className="text-body-m text-fg-2">{SESSION_SHEET.nothing}</p>
  return (
    <>
      <Predicted ratings={ratings} people={[person]} film={film} />
      {lines.length > 0 && <EvidenceKey />}
      <EloGroups
        lines={lines}
        label={SESSION_SHEET.why}
        render={(line) => (
          <BillboardEvidence
            key={`${line.people.join(' ')}:${line.text}`}
            line={line}
            people={unnamed}
          />
        )}
        after={
          without && (
            <li className="text-evidence text-ink-2">
              {person.owner && unknownTaste
                ? unknownTaste
                : SESSION_SHEET.noFact(person.label)}
            </li>
          )
        }
      />
    </>
  )
}
