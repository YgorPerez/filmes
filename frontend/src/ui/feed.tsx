import { AppLink, BusyLabel } from './ds/button'
import {
  type ReactNode,
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentType,
} from 'react'
import { publicListPath } from '#/content/session-request'
import {
  historyWatchPath,
  watchPagePath,
  BLOCKED_PATH,
  HISTORY_PATH,
} from '#/content/person-action'
import type {
  FeedCard,
  FeedScreenPage,
  WriteupCard,
  WriteupsScreenPage,
} from '#/platform/lists'
import { shortDate, TAB_LANDINGS } from './dates'
import { buttonClass, formButtonClass } from './ds/button-class'
import { EmptyState } from './ds/notice'
import { Poster } from './ds/poster'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { Icon } from './ds/icons'
import {
  PROFILE,
  FEED,
  FEED_WORDS,
  WATCHED,
  WRITEUPS,
  PROFILE_SEARCH,
  excerpt,
  SPOILER,
} from './social-labels'
import { SegmentedLinks } from './ds/segmented'
import { followerViewPath, ACCOUNT_PAGE, MY_DATA_PAGE } from '#/content/paths'
import { LinkList, LinkRow } from './ds/fold-row'
import type { ListPages } from './social-queries'
import { LoadMore, VirtualGrid, type GridColumns } from './ds/virtual-grid'
import type { FollowSuggestion, ProfileMatch } from '@filmes/engine'
import { TextField } from './ds/field'
import { cx } from './ds/cx'

// The foot of a list that grows as it scrolls (#894): the button that asks for the next page by hand (by keyboard, or
// where scrolling did not), what it waits for while the page comes, and why it did not come, with the way to ask
// again.

/** The next page, as the route's infinite query gives it. */
export type MorePages = Pick<ListPages<unknown>, 'more' | 'loading' | 'failed'>

/** The list's words: the button, while it waits, the failure and the
 * button after it. */
export interface MoreWords {
  readonly more: string
  readonly loading: string
  readonly failed: string
  readonly retry: string
}

function MoreButton({
  more,
  words,
  onMore,
}: {
  more: MorePages
  words: MoreWords
  /** Asks for the page by hand. */
  onMore: () => void
}) {
  const failed = more.failed && !more.loading
  return (
    <div className="flex flex-col items-center gap-xs">
      {failed && (
        <p role="status" className="text-meta text-ink-2">
          {words.failed}
        </p>
      )}
      <button
        type="button"
        aria-disabled={more.loading}
        onClick={() => {
          if (!more.loading) onMore()
        }}
        className={formButtonClass({ variant: 'option' })}
      >
        <BusyLabel
          busy={more.loading}
          label={failed ? words.retry : words.more}
          pending={words.loading}
        />
      </button>
    </div>
  )
}

// A list of rows that grows as it scrolls (#895, map #887): the Feed, the Diário, the Perfil's Diário and the follow
// lists. Only the rows near the screen are drawn (`VirtualGrid` with one column); the next page comes when the end
// nears the screen, and the button at the foot asks for it by hand, then puts the focus on the first row it added.
// After a page that failed, scrolling waits for the button.

const ONE_COLUMN: GridColumns = [{ from: 0, count: 1 }]

/** What takes the focus in a row the button added. */
const FOCUSABLE = 'a[href], button, summary, input, [tabindex]'

export function PagedList<T>({
  items,
  keyOf,
  itemId,
  renderItem,
  label,
  className = 'flex flex-col',
  itemClassName,
  estimateRow,
  more,
  hasMore,
  words,
  Foot = MoreButton,
}: {
  items: ReadonlyArray<T>
  keyOf: (item: T) => string
  /** The row's id: a link lands there, and the focus finds it. */
  itemId: (item: T) => string
  /** What goes in the row's `<li>`. */
  renderItem: (item: T, index: number) => ReactNode
  label: string
  className?: string
  itemClassName?: string
  /** A row's height before it is measured, in px. */
  estimateRow: number
  /** The next page; none, the list holds what it has. */
  more?: MorePages
  /** Whether a page comes after the last one read. */
  hasMore: boolean
  words: MoreWords
  /** The foot that asks for the next page: the old world's button, or
   * the design system's (`ds/load-more.tsx`) on a screen that moved. */
  Foot?: ComponentType<{
    more: MorePages
    words: MoreWords
    onMore: () => void
  }>
}) {
  // The row the button's page starts at, and the last one focused, so a
  // page that scrolling brings later does not take the focus again.
  const [focusOn, setFocusOn] = useState<number | null>(null)
  const focused = useRef<number | null>(null)
  const idOf = useEffectEvent(itemId)
  useEffect(() => {
    if (focusOn === null || focused.current === focusOn) return
    const item = items[focusOn]
    if (item === undefined) return
    // The virtual grid draws the new rows a frame or two later: wait for
    // the row before taking the focus, for a while.
    let frame = 0
    const tries = { left: 60 }
    const attempt = () => {
      const target = document
        .getElementById(idOf(item))
        ?.querySelector<HTMLElement>(FOCUSABLE)
      if (target) {
        focused.current = focusOn
        target.focus()
      } else if (tries.left-- > 0) frame = requestAnimationFrame(attempt)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [items, focusOn])
  const auto = more && hasMore && !more.failed ? more.more : undefined
  return (
    <>
      <VirtualGrid
        items={items}
        keyOf={keyOf}
        itemId={(_, item) => itemId(item)}
        renderItem={renderItem}
        columns={ONE_COLUMN}
        estimateRow={estimateRow}
        onEnd={auto}
        label={label}
        className={className}
        itemClassName={itemClassName}
      />
      {hasMore && more && (
        <Foot
          more={more}
          words={words}
          onMore={() => {
            setFocusOn(items.length)
            more.more()
          }}
        />
      )}
    </>
  )
}

/** The design system's foot (#993) for a `PagedList` of rows: the same
 * button, failure and retry, with row skeletons, since the rows are not
 * cards (#1237). */
export function LoadMoreFoot({
  more,
  words,
  onMore,
}: {
  more: MorePages
  words: MoreWords
  onMore: () => void
}) {
  return (
    <LoadMore
      loading={more.loading}
      failed={more.failed}
      words={words}
      onMore={onMore}
      skeletons={2}
      shape="rows"
    />
  )
}

// Finding Perfis to follow (#929, map #919; on the design system in #993): a GET form to `/feed` or `/amigos`
// (`?pessoa=`, so it works before the JavaScript) that searches the public Perfis by name or handle, and, while her
// Feed is empty, the Perfis of the Pessoas she shared a Sessão or a Casa with. The box is always open: it is the
// first thing to do on an empty Feed, and one line on a full one. Each name opens the Perfil, where Seguir is. What
// comes in already passed the Visibilidade: a closed Perfil, a Bloqueio and a Pessoa without a Conta never show.

/** The shortest text the engine searches (`PROFILE_SEARCH_MIN`). */
const MIN_LETTERS = 2

type ProfileSearchProps = {
  /** The text searched; '' for none. */
  query: string
  results: readonly ProfileMatch[]
  suggestions: readonly FollowSuggestion[]
  /** Whether to show the suggestions: only on the empty Feed. */
  suggest: boolean
  /** Where the search goes: the Feed, or Amigos, which shows it (#1456). */
  action?: string
  tab?: FriendsTab
}

const perfil = (handle: string) => `/u/${encodeURIComponent(handle)}`

export function ProfileSearch({
  query,
  results,
  suggestions,
  suggest,
  action = '/feed',
  tab,
}: ProfileSearchProps) {
  const t = PROFILE_SEARCH
  return (
    <section aria-label={t.title} className="flex flex-col gap-4">
      <form
        method="get"
        action={action}
        role="search"
        aria-label={t.search}
        className="flex items-end gap-2"
      >
        {tab === 'resenhas' && <input type="hidden" name="aba" value={tab} />}
        <div className="min-w-0 flex-1">
          <TextField
            type="search"
            name="pessoa"
            label={t.label}
            icon="search"
            defaultValue={query}
            required
            minLength={MIN_LETTERS}
            autoComplete="off"
          />
        </div>
        <button
          type="submit"
          className={buttonClass({
            variant: 'secondary',
            className: 'min-h-12',
          })}
        >
          {t.submit}
        </button>
      </form>
      {query !== '' && <Results query={query} results={results} />}
      {suggest && <Suggestions suggestions={suggestions} />}
    </section>
  )
}

/** Perfis from her Sessões and Casas, offered when her Feed is empty. */
function Suggestions({
  suggestions,
}: {
  suggestions: ProfileSearchProps['suggestions']
}) {
  if (suggestions.length === 0) return null
  const t = PROFILE_SEARCH.suggestions
  return (
    <div className="flex flex-col gap-1">
      <LinkList
        title={t.title}
        items={suggestions.map((person) => ({
          href: perfil(person.handle),
          label: person.name,
          hint: [
            person.sessions > 0 && t.sessions(person.sessions),
            person.household && t.household,
          ]
            .filter(Boolean)
            .join(' · '),
        }))}
      />
    </div>
  )
}

function Results({
  query,
  results,
}: {
  query: string
  results: readonly ProfileMatch[]
}) {
  const t = PROFILE_SEARCH
  if (query.replace(/\s/g, '').length < MIN_LETTERS)
    return <p className="text-body-m text-fg-2">{t.short}</p>
  if (results.length === 0)
    return <p className="text-body-m text-fg-2">{t.none(query)}</p>
  return (
    <LinkList
      title={t.results}
      items={results.map((person) => ({
        href: perfil(person.handle),
        label: person.name,
        hint: `/u/${person.handle}`,
        ...(person.following && { aside: t.following }),
      }))}
    />
  )
}

// The frame of every screen under Amigos (#993, map #985): the design system's canvas, the 720px column with the 16px
// gutter, the way back on a screen one step down (a Perfil's followers go back to the Perfil), the title set
// condensed, a line under it, then the screen. While its data comes, `busy` tells the screen reader once, and the
// screen draws its own skeleton in place of what it waits for.

type SocialPageProps = {
  title: ReactNode
  /** Artwork alongside the title and its lead. */
  poster?: ReactNode
  /** One line under the title. */
  lead?: ReactNode
  /** The screen one step up: a Perfil, Amigos. */
  back?: { href: string; label: string }
  busy?: boolean
  /** Beside the title, at its right (a Perfil's count of films). */
  aside?: ReactNode
  /** A head of its own in place of the title, the way back and `aside`:
   * Explorar's tabs over Chegou (#1478), whose current tab names it. */
  head?: ReactNode
  children: ReactNode
}

/** The title of a social page: beside its poster, or large over the lead. */
function PageTitle({
  title,
  poster,
  lead,
  head,
  aside,
}: Pick<SocialPageProps, 'title' | 'poster' | 'lead' | 'head' | 'aside'>) {
  return (
    <>
      {poster ? (
        <div className="flex items-center gap-4">
          {poster}
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="text-title-l text-balance wrap-anywhere font-stretch-condensed">
              {title}
            </h1>
            {lead}
          </div>
        </div>
      ) : (
        head === undefined && (
          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 text-display text-balance break-words font-stretch-condensed min-[900px]:text-display-wide">
              {title}
            </h1>
            {aside}
          </div>
        )
      )}
      {!poster && lead && (
        <div className="text-body-m text-pretty text-fg-2">{lead}</div>
      )}
    </>
  )
}

export function SocialPage({
  title,
  poster,
  lead,
  back,
  busy = false,
  aside,
  head,
  children,
}: SocialPageProps) {
  return (
    <div className="min-h-full bg-canvas font-ui text-fg">
      <main
        aria-busy={busy || undefined}
        className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-3 pb-10 min-[900px]:pt-8"
      >
        {head}
        <header
          className={cx(
            'flex flex-col gap-1',
            back === undefined && head === undefined && 'pt-3',
            head !== undefined && '-mt-3',
          )}
        >
          {head === undefined && back && (
            <AppLink
              href={back.href}
              data-back=""
              className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-2 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              <Icon name="back" size={20} />
              {back.label}
            </AppLink>
          )}
          <PageTitle
            title={title}
            poster={poster}
            lead={lead}
            head={head}
            aside={aside}
          />
          {busy && <p className="sr-only">Carregando…</p>}
        </header>
        {children}
      </main>
    </div>
  )
}

// A Resenha with a Spoiler, folded (#1297): a native `<details>` whose summary says what a tap does now, "Mostrar
// spoiler" closed and "Esconder spoiler" open, so the fold reads the same before the script. Each place keeps its
// summary's own look (`summaryClassName`).

export function SpoilerFold({
  className,
  summaryClassName,
  children,
}: {
  className?: string
  summaryClassName?: string
  children: ReactNode
}) {
  return (
    <details className={cx('group/spoiler', className)}>
      <summary className={cx('cursor-pointer', summaryClassName)}>
        <span className="group-open/spoiler:hidden">{SPOILER.show}</span>
        <span className="hidden group-open/spoiler:inline">{SPOILER.hide}</span>
      </summary>
      {children}
    </details>
  )
}

// `/feed` (#599, map #459; redesigned for the phone in #993, map #985): what the Pessoas she follows watched and the Listas
// they made or changed, newest first (`feed`, #598). Each row is the poster, who did what and when, the title, her Nota, the
// start of her text (folded when it has a Spoiler), its Curtidas and comments, and the way to it: the poster, the title and
// the button open the watch's own page, where she hearts and comments, or the Lista's (#1039). The list grows as it scrolls
// (#895): the next page comes as its end nears the screen, and the button at the foot asks for it by hand. The people search
// (#929) sits under the title, empty Feed or not; on the empty one it also suggests the Pessoas of her Sessões and Casas.
// Since #1746 (map #1740) the timeline is their Histórico: every watch, on the day watched, the days of an import gathered
// into one card that opens the list of its films, and a Sessão's film with who watched with her.

/** A row before it is measured: the poster's height and its margins. */
const CARD_ROW = 132

const keyOf = (item: FeedCard) => {
  switch (item.kind) {
    case 'list':
      return `l-${item.list.id}`
    case 'imports':
      return `i-${item.person.handle}-${item.at}-${item.source.kind}-${item.watches[0]?.id ?? ''}`
    default:
      return `${item.kind[0]}-${item.person.handle}-${item.watch.id}`
  }
}

export function FeedScreen({
  page,
  more,
  people,
}: {
  /** The people search (#929). */
  people?: ReactNode
  /** The pages read so far, as one: the cards and the last one's `next`. */
  page: FeedScreenPage
  /** The next page; none, the Feed holds what it has. */
  more?: MorePages
}) {
  return (
    <SocialPage title={FEED.title} lead={FEED.lead}>
      {people}
      <FeedList page={page} more={more} />
    </SocialPage>
  )
}

/** The Feed's cards, growing as they scroll, or the empty Feed: the
 * body of both the Feed and Amigos' Seguindo tab. */
export function FeedList({
  page,
  more,
}: {
  page: FeedScreenPage
  more?: MorePages
}) {
  const { items, next } = page
  if (items.length === 0)
    return (
      <EmptyState icon="friends" title={FEED.empty.title}>
        {FEED.empty.body}
      </EmptyState>
    )
  return (
    <div>
      <PagedList
        items={items}
        keyOf={keyOf}
        itemId={(item) => `feed-${keyOf(item)}`}
        renderItem={(item) => <FeedRow item={item} />}
        label={FEED.title}
        className="flex flex-col border-b border-line"
        itemClassName="flex gap-3 border-t border-line py-3.5"
        estimateRow={CARD_ROW}
        more={more}
        hasMore={next !== null}
        words={FEED_WORDS}
        Foot={LoadMoreFoot}
      />
      {next === null && (
        <p className="pt-4 text-center text-caption text-fg-2">{FEED.end}</p>
      )}
    </div>
  )
}

/** One card of the Feed: the poster, who and what, the title, the Nota,
 * the Resenha, its reactions and the way to it. Resenhas uses it too
 * (#1680). */
function FeedRow({ item }: { item: FeedCard }) {
  const { person, counts } = item
  const title = titleOf(item)
  const href = hrefOf(item)
  return (
    <>
      {/* The title is the link a screen reader hears. */}
      <AppLink
        href={href}
        tabIndex={-1}
        aria-hidden="true"
        className="block w-16 shrink-0 self-start"
      >
        <Poster
          src={item.poster}
          title={title}
          sizes="64px"
          className="rounded-sm"
        />
      </AppLink>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-caption text-fg-2">
          <AppLink
            href={`/u/${person.handle}`}
            className="tap-target font-semibold text-fg underline-offset-3 hover:underline"
          >
            {headline(item)}
          </AppLink>{' '}
          <When item={item} />
        </p>
        <h2 className="text-title-s text-balance font-stretch-semi-condensed">
          <AppLink
            href={href}
            className="tap-target text-fg underline-offset-3 hover:underline"
          >
            {title}
          </AppLink>
        </h2>
        {item.kind === 'list' && <List item={item} />}
        {(item.kind === 'watch' || item.kind === 'session') && (
          <Said
            rating={item.watch.rating}
            text={item.watch.text}
            spoiler={item.watch.spoiler}
          />
        )}
        {item.kind === 'session' && <Company item={item} />}
        {item.kind === 'imports' && <Imports item={item} />}
        {counts && (counts.hearts > 0 || counts.comments > 0) && (
          <p className="flex items-center gap-1.5 text-caption text-fg-2 tabular-nums">
            <Icon name="heart" size={16} />
            {PROFILE.watch.reactions(counts.hearts, counts.comments)}
          </p>
        )}
        <AppLink
          href={href}
          className={buttonClass({
            variant: 'quiet',
            className: '-ml-2 self-start',
          })}
        >
          {item.kind === 'list' ? FEED.seeList : FEED.seeEntry}
        </AppLink>
      </div>
    </>
  )
}

/** The day after the headline: of an entry, the day she watched ("em 3
 * dez 2026", or that she does not remember), never the day she wrote it,
 * which only orders the Feed (#1108); of a Lista, the day it changed. */
function When({ item }: { item: FeedCard }) {
  switch (item.kind) {
    case 'session':
      return (
        <span className="tabular-nums">
          {WATCHED.pick.on(shortDate(item.at))}
        </span>
      )
    case 'list':
      return (
        <>
          · <span className="tabular-nums">{shortDate(item.at)}</span>
        </>
      )
    case 'imports':
      return (
        <>
          <Day day={item.day} />{' '}
          {FEED.via(FEED.sources[item.source.kind] ?? FEED.otherSource)}
        </>
      )
    default:
      return <Day day={item.watch.day} />
  }
}

/** The day she watched it, or that she does not remember. */
function Day({ day }: { day: string | null }) {
  return day === null ? (
    <>
      · <span>{FEED.forgot}</span>
    </>
  ) : (
    <span className="tabular-nums">{FEED.on(shortDate(day))}</span>
  )
}

const titleOf = (item: FeedCard) => {
  switch (item.kind) {
    case 'list':
      return item.list.title
    case 'imports':
      return FEED.importTitle(item.watches.map((watch) => watch.title))
    default:
      return item.watch.title
  }
}

/** The page the card opens: the Lista's, the watch's, the import day's. */
const hrefOf = (item: FeedCard) => {
  const { handle } = item.person
  switch (item.kind) {
    case 'list':
      return publicListPath(handle, item.list.id)
    case 'imports':
      return historyWatchPath(handle, item.id)
    default:
      return watchPagePath(handle, item.watch)
  }
}

const headline = (item: FeedCard) => {
  const { name } = item.person
  switch (item.kind) {
    case 'list':
      return item.list.created ? FEED.newList(name) : FEED.changedList(name)
    case 'imports':
      return FEED.watchedMany(name, item.watches.length)
    default:
      return item.watch.rewatch ? FEED.rewatched(name) : FEED.watched(name)
  }
}

/** Her Nota of the film, "9 de 10". */
function Rating({ rating }: { rating: number }) {
  return (
    <p
      aria-label={FEED.ratingLabel(rating)}
      className="text-control-s text-fg tabular-nums"
    >
      {FEED.rating(rating)}
    </p>
  )
}

/** Her Nota and what she wrote, the Spoiler folded. */
function Said({
  rating,
  text,
  spoiler,
}: {
  rating: number | null
  text: string | null
  spoiler: boolean
}) {
  return (
    <>
      {rating !== null && <Rating rating={rating} />}
      {text !== null &&
        (spoiler ? (
          <SpoilerFold
            className="text-body-m"
            summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
          >
            <p className="text-pretty break-words whitespace-pre-line">
              {excerpt(text)}
            </p>
          </SpoilerFold>
        ) : (
          <p className="text-body-m text-pretty break-words whitespace-pre-line">
            {excerpt(text)}
          </p>
        ))}
    </>
  )
}

/** Who watched a Sessão's film with her, when the viewer may know. */
function Company({ item }: { item: Extract<FeedCard, { kind: 'session' }> }) {
  const line = FEED.with(
    item.with.named.map((person) => person.name),
    item.with.you,
    item.with.others,
  )
  return line === null ? null : <p className="text-caption text-fg-2">{line}</p>
}

/** The films of an import day, folded: each with her Nota, to her mark. */
function Imports({ item }: { item: Extract<FeedCard, { kind: 'imports' }> }) {
  return (
    <details className="text-body-m">
      <summary className="flex min-h-11 cursor-pointer items-center text-fg-2 underline underline-offset-3">
        {FEED.seeFilms(item.watches.length)}
      </summary>
      <ul className="flex flex-col gap-1 pb-1">
        {item.watches.map((watch) => (
          <li key={watch.id} className="flex items-baseline gap-2">
            <AppLink
              href={watchPagePath(item.person.handle, watch)}
              className="tap-target text-fg underline-offset-3 hover:underline"
            >
              {watch.title}
            </AppLink>
            {watch.rating !== null && (
              <span
                aria-label={FEED.ratingLabel(watch.rating)}
                className="text-caption text-fg-2 tabular-nums"
              >
                {FEED.rating(watch.rating)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

function List({ item }: { item: Extract<FeedCard, { kind: 'list' }> }) {
  const { list } = item
  return (
    <>
      <p className="text-caption text-fg-2">
        {FEED.films(list.films)}
        {list.ranked && ` · ${FEED.ranked}`}
      </p>
      {list.description !== null && (
        <p className="text-body-m text-pretty break-words">
          {excerpt(list.description)}
        </p>
      )}
      {list.preview.length > 0 && (
        <p className="line-clamp-2 text-caption text-fg-2">
          {list.preview.map((film) => film.title).join(' · ')}
        </p>
      )}
    </>
  )
}

/** The Feed while it loads: its title, the search box and three rows in
 * the shape of a card, so nothing jumps when it lands. */
export function FeedSkeleton() {
  return (
    <SocialPage title={FEED.title} lead={FEED.lead} busy>
      <Skeleton className="h-12 w-full rounded-md" />
      <div className="flex flex-col">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex gap-3 border-t border-line py-3.5">
            <Skeleton className="aspect-[2/3] w-16 shrink-0 rounded-sm" />
            <div className="flex flex-1 flex-col gap-1">
              <SkeletonText width="45%" className="text-caption" />
              <SkeletonText width="70%" className="text-title-s" />
              <SkeletonText width="90%" />
              <SkeletonText width="60%" />
            </div>
          </div>
        ))}
      </div>
    </SocialPage>
  )
}

// Amigos' two tabs and its Resenhas (#1680, map #1676). Seguindo is the Feed; Resenhas the public watches with what she
// thought (the Diário's Resenhas became them, #1744), from anyone whose Perfil she sees (`publicWriteups`, #1679), as the
// Feed's cards: who, the film, the Nota, the text (folded behind its Spoiler), the Curtidas and comments, and the way to the
// watch's page. "Populares da semana" heads the popular part and "Recentes" the rest. The list grows as it scrolls, like the
// Feed. The tabs are links (`?aba=resenhas`), working without the JavaScript.

export type FriendsTab = 'feed' | 'resenhas'

/** The address of each tab of Amigos. */
const friendsTabPath = (tab: FriendsTab) =>
  tab === 'resenhas' ? '/amigos?aba=resenhas' : '/amigos'

export function FriendsTabs({ current }: { current: FriendsTab }) {
  return (
    <SegmentedLinks
      label={WRITEUPS.tabs.label}
      route
      options={[
        {
          href: friendsTabPath('feed'),
          label: WRITEUPS.tabs.following,
          current: current === 'feed',
        },
        {
          href: friendsTabPath('resenhas'),
          label: WRITEUPS.tabs.writeups,
          current: current === 'resenhas',
        },
      ]}
    />
  )
}

const writeupsKeyOf = (item: WriteupCard) => item.watch.target

/** The heading a row opens with: the first popular one's and the first
 * recent one's. */
const headingAt = (items: readonly WriteupCard[], index: number) => {
  const item = items[index]
  if (item === undefined) return null
  const before = items[index - 1]
  if (item.popular) return index === 0 ? WRITEUPS.popular : null
  return before === undefined || before.popular ? WRITEUPS.recent : null
}

export function WriteupsList({
  page,
  more,
}: {
  /** The pages read so far, as one. */
  page: WriteupsScreenPage
  /** The next page; none, the list holds what it has. */
  more?: MorePages
}) {
  const { items, next } = page
  if (items.length === 0)
    return (
      <EmptyState icon="comment" title={WRITEUPS.empty.title}>
        {WRITEUPS.empty.body}
      </EmptyState>
    )
  return (
    <div>
      <PagedList
        items={items}
        keyOf={writeupsKeyOf}
        itemId={(item) => `resenha-${writeupsKeyOf(item)}`}
        renderItem={(item, index) => {
          const heading = headingAt(items, index)
          return (
            <>
              {heading !== null && (
                <h3 className="pt-4 pb-1 text-title-s">{heading}</h3>
              )}
              <div className="flex gap-3 border-t border-line py-3.5">
                <FeedRow item={item} />
              </div>
            </>
          )
        }}
        label={WRITEUPS.title}
        className="flex flex-col border-b border-line"
        estimateRow={CARD_ROW}
        more={more}
        hasMore={next !== null}
        words={FEED_WORDS}
        Foot={LoadMoreFoot}
      />
      {next === null && (
        <p className="pt-4 text-center text-caption text-fg-2">
          {WRITEUPS.end}
        </p>
      )}
    </div>
  )
}

const SITE_FOOTER = { credits: 'Créditos das fontes' } as const

// The footer with the link to the sources' credits (#292), only where someone without the app's tabs lands: `/entrar`
// and the Session link's pages (`/participar`, Como foi). In the app the link is a row of Você (#1537); the
// attributions the sources ask for next to the data ("dados: JustWatch", "Fonte: Wikidata") stay where they are.

/** The credits page's route (`routes/creditos.tsx`). */
export const CREDITS_PATH = '/creditos'

/** The page's column, so the footer shares its left edge: `page` the
 * 720px of the Session link's pages (#1037), `card` the 464px of
 * `/entrar`'s card. */
const WIDTHS = {
  page: 'max-w-page',
  card: 'max-w-[464px]',
} as const

export function SiteFooter({
  width = 'page',
}: {
  width?: keyof typeof WIDTHS
}) {
  return (
    <footer className="mt-auto border-t border-rule">
      <div className={`mx-auto px-2xl py-md text-meta ${WIDTHS[width]}`}>
        <AppLink
          href={CREDITS_PATH}
          className="inline-flex min-h-touch items-center text-ink-2 underline underline-offset-3 hover:text-ink"
        >
          {SITE_FOOTER.credits}
        </AppLink>
      </div>
    </footer>
  )
}

// Amigos opens on the Feed. Você groups her own links and settings.

const InstallRow = lazy(async () => ({
  default: (await import('./install-sheet')).InstallRow,
}))

const { friends, you } = TAB_LANDINGS

function Landing({
  title,
  lead,
  search,
  single = false,
  children,
}: {
  title: string
  /** Under the title: the e-mail she entered with, on Você. */
  lead?: ReactNode
  search?: ReactNode
  /** One column at every width: Amigos' Feed, which reads down (#1456). */
  single?: boolean
  children: ReactNode
}) {
  // The page's `main`, so a screen reader jumps to it (#1060).
  return (
    <main className="bg-canvas font-ui text-fg">
      <div className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-6 pb-10 min-[900px]:max-w-wide min-[900px]:pt-10">
        <header className={search ? 'relative max-w-page' : undefined}>
          <h1 className="pe-12 text-display font-stretch-condensed min-[900px]:text-display-wide">
            {title}
          </h1>
          {search}
          {lead && <p className="mt-1 text-body-m text-fg-2">{lead}</p>}
        </header>
        <div
          className={
            single
              ? 'flex max-w-page flex-col gap-6'
              : 'flex flex-col gap-6 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-x-8'
          }
        >
          {children}
        </div>
      </div>
    </main>
  )
}

/** Amigos opens on the Feed (#1976). The search for a Perfil waits behind
 * the icon in the header; a direct search, the trip back from a Perfil and
 * the empty Feed, whose suggestions are the way in (#929), open it. */
export function FriendsLanding({
  query,
  searchOpen,
  people,
  tabs,
  heading,
  children,
}: {
  query: string
  /** The search starts open. */
  searchOpen: boolean
  people: ReactNode
  tabs: ReactNode
  heading: string
  children: ReactNode
}) {
  return (
    <Landing
      title={friends.title}
      single
      search={
        <SearchFold key={query} open={searchOpen}>
          {people}
        </SearchFold>
      }
    >
      <section aria-labelledby="amigos-feed" className="flex flex-col gap-2">
        <h2 id="amigos-feed" className="sr-only">
          {heading}
        </h2>
        {tabs}
        {children}
      </section>
    </Landing>
  )
}

/** The header's search icon over Amigos' search: opening it puts the
 * focus in the field, Esc or the ✕ close it and bring the focus back to
 * the icon. Only a tap or a key moves the focus: the fold that starts open
 * (a search, the empty Feed) leaves it where it is. */
function SearchFold({
  open,
  children,
}: {
  open: boolean
  children: ReactNode
}) {
  const asked = useRef(false)
  return (
    <details
      open={open}
      className="group"
      onToggle={({ currentTarget }) => {
        if (!asked.current) return
        asked.current = false
        currentTarget
          .querySelector<HTMLElement>(
            currentTarget.open ? 'input[type=search]' : 'summary',
          )
          ?.focus()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return
        event.preventDefault()
        asked.current = true
        event.currentTarget.open = false
      }}
    >
      <summary
        aria-label={PROFILE_SEARCH.search}
        onClick={() => {
          asked.current = true
        }}
        className="absolute top-0 right-0 flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-brand-ink transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden"
      >
        <Icon name="search" size={22} className="group-open:hidden" />
        <Icon name="close" size={22} className="hidden group-open:block" />
      </summary>
      <div className="pt-4">{children}</div>
    </details>
  )
}

function FriendsPrivacy({ handle }: { handle: string }) {
  const profile = perfil(handle)
  const items = [
    { href: `${profile}/seguindo`, label: friends.following },
    { href: `${profile}/seguidores`, label: friends.followers },
    { href: followerViewPath(handle), label: friends.asFollower },
    { href: '/pessoas', label: friends.people },
    { href: BLOCKED_PATH, label: friends.blocked },
  ]
  return (
    <li className="border-t border-line">
      <details className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-fg transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-title-s">{friends.privacy.label}</span>
            <span className="mt-0.5 block text-caption text-fg-2">
              {friends.privacy.hint}
            </span>
          </span>
          <Icon
            name="chevronDown"
            size={20}
            className="shrink-0 text-fg-2 transition-[rotate] duration-(--duration-state) group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <ul className="pl-4">
          {items.map((item) => (
            <li key={item.href} className="border-t border-line">
              <LinkRow item={item} />
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}

/** Você, the one menu of her own places (#1419): her name and e-mail,
 * her taste (one door, Meu gosto, which holds Notas and Importar, #1456),
 * her record, her account and devices (with "Instalar o app"
 * on a phone's browser, #1302), Operações for an admin, the sources'
 * credits (#1537), and Sair. Each
 * place once (#1230): what lives in Meu gosto (Programas, Como o app
 * escolhe, Importar, the queue, the Trakt) is reached from there, and
 * Meu gosto has no row of Você's (its Diário, Estatísticas, Dados and
 * Conta are here only). */
/** Her record: Histórico, Listas, Estatísticas, Perfil, Amigos and Casas.
 * The longest list owns the right column on a desktop, so her settings sit
 * under her taste with no hole between (#1427). */
function RecordLinks({ handle, stats }: { handle: string; stats: string }) {
  return (
    <div className="min-[900px]:col-start-2 min-[900px]:row-span-2 min-[900px]:row-start-1">
      <LinkList
        title={you.record}
        items={[
          { href: HISTORY_PATH, ...you.history },
          { href: '/listas', ...you.lists },
          { href: stats, ...you.stats },
          { href: `/u/${encodeURIComponent(handle)}`, ...you.profile },
        ]}
      >
        <FriendsPrivacy handle={handle} />
        <li className="border-t border-line">
          <LinkRow item={{ href: '/casas', ...you.households }} />
        </li>
      </LinkList>
    </div>
  )
}

export function YouLanding({
  name,
  email,
  handle,
  stats,
  admin,
  pushFailing,
}: {
  name: string
  email: string
  /** Her Perfil's handle (her slug). */
  handle: string
  /** Her Estatísticas' address. */
  stats: string
  admin: boolean
  /** The push keeps failing: Operações says so, for an admin. */
  pushFailing: boolean
}) {
  return (
    <Landing
      title={name}
      lead={
        <>
          <span className="sr-only">{you.signedInAs} </span>
          {email}
        </>
      }
    >
      <LinkList
        title={you.taste}
        items={[{ href: '/meu-gosto', ...you.myTaste }]}
      />
      <RecordLinks handle={handle} stats={stats} />
      <div className="flex flex-col gap-6">
        <LinkList
          title={you.settings}
          items={settingsLinks(admin, pushFailing)}
        >
          <Suspense fallback={null}>
            <InstallRow />
          </Suspense>
        </LinkList>
        <Logout />
      </div>
    </Landing>
  )
}

/** Her account and devices, Operações for an admin, and the sources'
 * credits, last (#1537). */
const settingsLinks = (admin: boolean, pushFailing: boolean) => [
  { href: MY_DATA_PAGE, ...you.data },
  { href: `${ACCOUNT_PAGE}#avisos`, ...you.notifications },
  { href: ACCOUNT_PAGE, ...you.account },
  ...(admin
    ? [
        {
          href: '/operacoes',
          ...you.operations,
          aside: pushFailing ? you.pushFailing : undefined,
        },
      ]
    : []),
  { href: CREDITS_PATH, ...you.credits },
]

function Logout() {
  return (
    <form method="post" action="/auth/logout">
      <button
        type="submit"
        className={buttonClass({ variant: 'secondary', className: 'w-full' })}
      >
        {you.logout}
      </button>
    </form>
  )
}
