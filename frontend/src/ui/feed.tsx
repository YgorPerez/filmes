import { Stars } from './ds/stars'
import { Button, AppLink } from './ds/button'
import { ReportProblem } from './report-button'
import { REPORT } from './report-sheet'
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentType,
} from 'react'
import {
  PRIVACY_EMAIL,
  PRIVACY_PATH,
  REPORT_SPOT,
  TERMS_PATH,
} from '#/content/terms'
import { CREDITS_PATH } from '#/content/paths'
import { publicListPath } from '#/content/session-request'
import {
  BLOCKED_PATH,
  watchPagePath,
  REACTIONS_SEND_PATH,
} from '#/content/person-action'
import { historyWatchPath } from '#/content/history-paths'
import { isReactionAnswer } from '#/content/reaction-search'
import { reactionsSubmit } from '#/content/reactions'
import { blockRow, FEED_ITEM } from '@filmes/finder/feed-words'
import { starsLabel } from '@filmes/finder/stars'
import { PostAnswers, ValidatedForm } from './post-form'
import type {
  BlockWatchCard,
  FeedCard,
  FeedScreenPage,
  WriteupCard,
  WriteupsScreenPage,
} from '#/platform/lists'
import { shortDate } from './dates'
import { TAB_LANDINGS } from './tab-landings'
import { MENU_ROW } from './ds/button-class'
import { EmptyState } from './ds/notice'
import { Poster } from './ds/poster'
import { Icon } from './ds/icons'
import {
  blockWhen,
  FEED,
  REACTIONS,
  FEED_WORDS,
  WATCHED,
  WRITEUPS,
  PROFILE_SEARCH,
  excerpt,
  SPOILER,
} from './social-labels'
import { SegmentedLinks } from './ds/segmented-links'
import { RowMenu } from './ds/fold-row'
import { LinkList } from './ds/link-list'
import type { ListPages } from './social-queries'
import {
  LoadMore,
  type LoadMoreWords,
  VirtualGrid,
  type GridColumns,
} from './ds/virtual-grid'
import type {
  FeedCompany,
  FollowSuggestion,
  ProfileMatch,
} from '@filmes/engine'
import { TextField } from './ds/field'
import { cx } from './ds/cx'
import { BESIDE, COLUMN, LEVEL, STAYS } from './ds/page-title'
import { ScreenBackLink } from './ds/screen-back-link'
import { Landing } from './landing'
import { UntilOpen } from './lost-page'

/** The next page, as the route's infinite query gives it. */
export type MorePages = Pick<ListPages<unknown>, 'more' | 'loading' | 'failed'>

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
  Foot = LoadMoreFoot,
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
  words: LoadMoreWords
  /** The foot that asks for the next page. */
  Foot?: ComponentType<{
    more: MorePages
    words: LoadMoreWords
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
  words: LoadMoreWords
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

// Finding Perfis to follow (#929, map #919; on the design system in #993): a GET form to `/amigos`
// (`?pessoa=`) that searches the public Perfis by name or handle, and, while her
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
  tab?: FriendsTab
}

const perfil = (handle: string) => `/u/${encodeURIComponent(handle)}`

export function ProfileSearch({
  query,
  results,
  suggestions,
  suggest,
  tab,
}: ProfileSearchProps) {
  const t = PROFILE_SEARCH
  return (
    <section aria-label={t.title} className="flex flex-col gap-4">
      <form
        method="get"
        action="/amigos"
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
        <Button type="submit" variant="secondary" className="min-h-12">
          {t.submit}
        </Button>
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
// gutter (from 900px the desktop's, with the title beside the screen), the way back on a screen one step down (a
// Perfil's followers go back to the Perfil), the title set condensed, a line under it, then the screen. While its data comes, `busy` tells the screen reader once, and the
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
  /** The whole width for the content, under the head: a Lista's posters. */
  wide?: boolean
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
  wide = false,
  children,
}: SocialPageProps) {
  const page = (
    <div className="min-h-full bg-canvas font-ui text-fg">
      <main
        aria-busy={busy || undefined}
        className={cx(
          'mx-auto max-w-page px-gutter pt-3 min-[900px]:max-w-wide min-[900px]:pt-8',
          wide ? COLUMN : BESIDE,
          'gap-6',
        )}
      >
        <div className={cx(COLUMN, 'gap-6', !wide && STAYS)}>
          {head}
          <header
            className={cx(
              'flex flex-col gap-1',
              back === undefined && head === undefined && 'pt-3',
              head !== undefined && '-mt-3',
            )}
          >
            {head === undefined && back && <ScreenBackLink back={back} />}
            <PageTitle
              title={title}
              poster={poster}
              lead={lead}
              head={head}
              aside={aside}
            />
            {busy && <p className="sr-only">Carregando…</p>}
          </header>
        </div>
        {wide ? (
          children
        ) : (
          <div className={cx(COLUMN, 'gap-6', back && LEVEL)}>{children}</div>
        )}
      </main>
    </div>
  )
  return busy ? <UntilOpen>{page}</UntilOpen> : page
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

// The Feed (#599, map #459; redesigned for the phone in #993, map #985): what the Pessoas she follows watched and the Listas
// they made or changed, newest first (`feed`, #598). Each row is the poster, who did what and when, the title, her Nota, the
// start of her text (folded when it has a Spoiler), the heart and the balloon with their counts, and the way to it: the
// poster and the title open the watch's own page, or the Lista's (#1039). The list grows as it scrolls
// (#895): the next page comes as its end nears the screen, and the button at the foot asks for it by hand. The people search
// (#929) sits under the title, empty Feed or not; on the empty one it also suggests the Pessoas of her Sessões and Casas.
// Since #1746 (map #1740) the timeline is their Histórico: every watch, on the day watched, and a Sessão's film with who
// watched with her. What one Pessoa saw close together is one card (#2960), a row of posters that opens the rest.

/** A row before it is measured: the poster's height and its margins. */
const CARD_ROW = 132

const keyOf = (item: FeedCard) => {
  switch (item.kind) {
    case 'list':
      return `l-${item.list.id}`
    case 'block':
      return `b-${item.target}`
    default:
      return `${item.kind[0]}-${item.person.handle}-${item.watch.id}`
  }
}

/** The Feed's cards, growing as they scroll, or the empty Feed: the
 * body of Amigos' Seguindo tab. */
export function FeedList({
  page,
  more,
  onHeart,
}: {
  page: FeedScreenPage
  more?: MorePages
  onHeart?: OnHeart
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
        renderItem={(item) => <FeedRow item={item} onHeart={onHeart} />}
        label={FEED.title}
        className="flex flex-col border-b border-line"
        itemClassName="flex gap-3 border-t border-line py-3.5 first:border-t-0"
        estimateRow={CARD_ROW}
        more={more}
        hasMore={next !== null}
        words={FEED_WORDS}
      />
      {next === null && (
        <p className="pt-4 text-center text-caption text-fg-2">{FEED.end}</p>
      )}
    </div>
  )
}

/** Her heart on `target` went through: the list says it in place. */
export type OnHeart = (target: string, hearted: boolean) => void

/** One card of the Feed: the poster, who and what, the title, the Nota,
 * the Resenha, the heart and the balloon. Resenhas uses it too (#1680). */
function FeedRow({ item, onHeart }: { item: FeedCard; onHeart?: OnHeart }) {
  if (item.kind === 'block') return <Block item={item} onHeart={onHeart} />
  const film = item.kind === 'list' ? item.list : item.watch
  const href = hrefOf(item)
  return (
    <>
      {/* The title is the link a screen reader hears. */}
      {item.kind !== 'list' && (
        <AppLink
          href={href}
          tabIndex={-1}
          aria-hidden="true"
          className="block w-16 shrink-0 self-start"
        >
          <Poster
            src={item.poster}
            title={film.title}
            sizes="64px"
            className="rounded-sm"
          />
        </AppLink>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-caption text-fg-2">
          <Person item={item} /> <When item={item} />
        </p>
        <h2 className="text-title-s text-balance font-stretch-semi-condensed">
          <AppLink
            href={href}
            className="tap-target text-fg underline-offset-3 hover:underline"
          >
            {film.title}
          </AppLink>
        </h2>
        {item.kind === 'list' ? (
          <List item={item} href={href} />
        ) : (
          <Said
            rating={item.watch.rating}
            text={item.watch.text}
            spoiler={item.watch.spoiler}
          />
        )}
        {item.kind === 'session' && <Company company={item.with} />}
        <Answers item={item} href={href} onHeart={onHeart} />
      </div>
    </>
  )
}

/** Who did it, to her Perfil. */
const Person = ({ item }: { item: FeedCard }) => (
  <AppLink
    href={`/u/${item.person.handle}`}
    className="tap-target font-semibold text-fg underline-offset-3 hover:underline"
  >
    {headline(item)}
  </AppLink>
)

/** A row of up to 5 posters under a headline. */
const ROW = 'grid max-w-[560px] grid-cols-5 gap-2'
const ROW_SIZES = '(min-width: 600px) 106px, 18vw'

/** What she saw close together (#2960): a row of posters, whose last place opens the rest. */
function Block({
  item,
  onHeart,
}: {
  item: Extract<FeedCard, { kind: 'block' }>
  onHeart?: OnHeart
}) {
  const href = hrefOf(item)
  const { shown, rest } = blockRow(item.films, item.watches)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <h2 className="text-title-s font-stretch-semi-condensed">
        <Person item={item} />
      </h2>
      <p className="text-caption text-fg-2 tabular-nums">{blockWhen(item)}</p>
      <ul className={cx(ROW, 'pt-2')}>
        {shown.map((watch) => (
          <li key={watch.id}>
            <WatchTile
              handle={item.person.handle}
              watch={watch}
              sizes={ROW_SIZES}
            />
          </li>
        ))}
        {rest > 0 && (
          <li>
            <AppLink
              href={href}
              aria-label={FEED_ITEM.seeAll(item.films)}
              className="flex aspect-[2/3] items-center justify-center rounded-sm bg-sunken text-title-s text-fg tabular-nums hover:underline"
            >
              {FEED_ITEM.more(rest)}
            </AppLink>
          </li>
        )}
      </ul>
      <Answers item={item} href={href} onHeart={onHeart} />
    </div>
  )
}

/** A film of a block: the poster to its watch's page, with her stars under it. */
export function WatchTile({
  handle,
  watch,
  sizes,
}: {
  handle: string
  watch: BlockWatchCard
  sizes: string
}) {
  const { rating } = watch
  return (
    <AppLink
      href={watchPagePath(handle, watch)}
      aria-label={
        rating === null ? watch.title : `${watch.title}, ${starsLabel(rating)}`
      }
      className="flex flex-col gap-1"
    >
      <Poster
        src={watch.poster}
        title={watch.title}
        sizes={sizes}
        className="rounded-sm"
      />
      {rating !== null && (
        <Stars rating={rating} className="text-caption text-fg-2" />
      )}
    </AppLink>
  )
}

const ANSWER =
  'inline-flex min-h-control min-w-control cursor-pointer items-center gap-1.5 text-caption text-fg-2 tabular-nums hover:text-fg'

/** The heart, given here, and the balloon, which opens the comments on the item's page (#2960), each with its count. */
function Answers({
  item: { counts, target },
  href,
  onHeart,
}: {
  item: FeedCard
  href: string
  onHeart?: OnHeart
}) {
  const [refused, setRefused] = useState<string>()
  if (!counts) return null
  const { hearts, comments, hearted } = counts
  const heart = (
    <>
      <Icon
        name="heart"
        size={20}
        filled={hearted}
        className={hearted ? 'text-brand-ink' : undefined}
      />
      {hearts > 0 && hearts.toLocaleString('pt-BR')}
    </>
  )
  const said = `${FEED_ITEM.heart}, ${FEED_ITEM.hearts(hearts)}`
  return (
    <div className="flex flex-wrap items-center">
      {hearted === undefined ? (
        <p className="inline-flex min-h-control min-w-control items-center gap-1.5 text-caption text-fg-2 tabular-nums">
          {heart}
          <span className="sr-only">{FEED_ITEM.hearts(hearts)}</span>
        </p>
      ) : (
        <PostAnswers
          onAnswer={(to) => {
            const answer = new URL(to, location.origin).searchParams.get(
              'reacao',
            )
            setRefused(
              isReactionAnswer(answer) ? REACTIONS.answers[answer] : undefined,
            )
            if (answer === null) onHeart?.(target, !hearted)
            return true
          }}
        >
          <ValidatedForm
            submit={reactionsSubmit}
            values={{
              acao: hearted ? 'descurtir' : 'curtir',
              alvo: target,
              voltar: '/amigos',
            }}
            action={REACTIONS_SEND_PATH}
          >
            {(busy) => (
              <button
                type="submit"
                aria-pressed={hearted}
                aria-label={said}
                disabled={busy}
                className={ANSWER}
              >
                {heart}
              </button>
            )}
          </ValidatedForm>
        </PostAnswers>
      )}
      <AppLink
        href={`${href}#curtidas`}
        aria-label={`${FEED_ITEM.comment}, ${FEED_ITEM.comments(comments)}`}
        className={ANSWER}
      >
        <Icon name="comment" size={20} />
        {comments > 0 && comments.toLocaleString('pt-BR')}
      </AppLink>
      {refused !== undefined && (
        <p role="alert" className="text-caption text-fg">
          {refused}
        </p>
      )}
    </div>
  )
}

/** The day after the headline: of an entry, the day she watched ("em 3
 * dez 2026", or that she does not remember), never the day she wrote it,
 * which only orders the Feed (#1108); of a Lista, the day it changed. */
function When({ item }: { item: Exclude<FeedCard, { kind: 'block' }> }) {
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
    default:
      return item.watch.day === null ? (
        <>
          · <span>{FEED.forgot}</span>
        </>
      ) : (
        <span className="tabular-nums">
          {FEED.on(shortDate(item.watch.day))}
        </span>
      )
  }
}

/** The page the card opens: the Lista's, the watch's, the block's. */
const hrefOf = (item: FeedCard) => {
  const { handle } = item.person
  switch (item.kind) {
    case 'list':
      return publicListPath(handle, item.list.id)
    case 'block':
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
    case 'block':
      return FEED_ITEM.watchedMany(name, item.films)
    default:
      return item.watch.rewatch ? FEED.rewatched(name) : FEED.watched(name)
  }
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
      {rating !== null && (
        <p>
          <Stars rating={rating} className="text-control-s text-fg" />
        </p>
      )}
      {text !== null &&
        (spoiler ? (
          <SpoilerFold
            className="text-body-m"
            summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
          >
            <p className="max-w-[65ch] text-pretty break-words whitespace-pre-line">
              {excerpt(text)}
            </p>
          </SpoilerFold>
        ) : (
          <p className="max-w-[65ch] text-body-m text-pretty break-words whitespace-pre-line">
            {excerpt(text)}
          </p>
        ))}
    </>
  )
}

/** Who watched a Sessão's film with her, when the viewer may know. */
export function Company({ company }: { company: FeedCompany }) {
  const line = FEED.with(
    company.named.map((person) => person.name),
    company.you,
    company.others,
  )
  return line === null ? null : <p className="text-caption text-fg-2">{line}</p>
}

/** What a Lista has: how many films, what she wrote of it and the posters of
 * the first ones, in the places of a block's row. */
function List({
  item,
  href,
}: {
  item: Extract<FeedCard, { kind: 'list' }>
  href: string
}) {
  const { list } = item
  return (
    <>
      <p className="text-caption text-fg-2">
        {FEED.films(list.films)}
        {list.ranked && ` · ${FEED.ranked}`}
      </p>
      {list.description !== null && (
        <p className="max-w-[65ch] text-body-m text-pretty break-words">
          {excerpt(list.description)}
        </p>
      )}
      {list.preview.length > 0 && (
        <AppLink
          href={href}
          tabIndex={-1}
          aria-hidden="true"
          className={cx(ROW, 'pt-1')}
        >
          {list.preview.map((film) => (
            <Poster
              key={film.film}
              src={film.poster}
              title={film.title}
              sizes={ROW_SIZES}
              className="rounded-sm"
            />
          ))}
        </AppLink>
      )}
    </>
  )
}

// Amigos' two tabs and its Resenhas (#1680, map #1676). Seguindo is the Feed; Resenhas the public watches with what she
// thought (the Diário's Resenhas became them, #1744), from anyone whose Perfil she sees (`publicWriteups`, #1679), as the
// Feed's cards: who, the film, the Nota, the text (folded behind its Spoiler), the Curtidas and comments, and the way to the
// watch's page. "Populares da semana" heads the popular part and "Recentes" the rest. The list grows as it scrolls, like the
// Feed. The tabs are links (`?aba=resenhas`).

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
  onHeart,
}: {
  onHeart?: OnHeart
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
                <h3 className="pt-4 text-title-s">{heading}</h3>
              )}
              <div
                className={cx(
                  'flex gap-3 border-line py-3.5',
                  heading === null && 'border-t',
                )}
              >
                <FeedRow item={item} onHeart={onHeart} />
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
      />
      {next === null && (
        <p className="pt-4 text-center text-caption text-fg-2">
          {WRITEUPS.end}
        </p>
      )}
    </div>
  )
}

// The footer with the privacy policy, the terms of use (#2532, #2533), the sources' credits (#292) and the privacy
// address, only where someone without the app's tabs lands: `/entrar`, the sign-up step (`/aceite`), the Session
// link's pages (`/participar`, Como foi). In the app the three are rows of Você (#1537); the attributions the sources
// ask for next to the data ("dados: JustWatch", "Fonte: Wikidata") stay where they are. Amigos' chunk carries it
// (#2532): kept small, one class and one list.

const FOOTER_LINKS = [
  [PRIVACY_PATH, 'Política de privacidade'],
  [TERMS_PATH, 'Termos de uso'],
  [CREDITS_PATH, 'Créditos das fontes'],
] as const

const FOOTER_LINK =
  'inline-flex min-h-control items-center text-fg-2 underline underline-offset-3 hover:text-fg'

/** The page's column, so the footer shares its left edge: `page` the
 * 720px of the Session link's pages (#1037), `card` the 464px of
 * `/entrar`'s card. */
const WIDTHS = {
  page: 'max-w-page',
  card: 'max-w-[464px]',
  login: 'max-w-[464px] min-[900px]:max-w-page',
} as const

export function SiteFooter({
  width = 'page',
  child,
  still = false,
}: {
  width?: keyof typeof WIDTHS
  /** On the Session's link, a child, or someone who may be one: her
   * "Relatar problema" takes no text and no image. */
  child?: boolean
  /** `/entrar`, which runs no script on a direct visit. */
  still?: boolean
}) {
  return (
    <footer className="mt-auto border-t border-line">
      <div
        className={`mx-auto flex flex-col px-4 py-2.5 text-caption ${WIDTHS[width]}`}
      >
        <p className="flex flex-wrap gap-x-3">
          {FOOTER_LINKS.map(([href, label]) => (
            <AppLink key={href} href={href} className={FOOTER_LINK}>
              {label}
            </AppLink>
          ))}
        </p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-fg-2">
          Privacidade:
          <a href={`mailto:${PRIVACY_EMAIL}`} className={FOOTER_LINK}>
            {PRIVACY_EMAIL}
          </a>
        </p>
        {still ? (
          <AppLink href={CREDITS_PATH + REPORT_SPOT} className={FOOTER_LINK}>
            {REPORT}
          </AppLink>
        ) : (
          <ReportProblem
            className={`${FOOTER_LINK} self-start`}
            child={child}
          />
        )}
      </div>
    </footer>
  )
}
// Amigos opens on the Feed (#1976); Você's landing is `you-landing.tsx`,
// out of the Feed's chunk.

const { friends } = TAB_LANDINGS

/** Amigos opens on the Feed (#1976). The search for a Perfil waits behind
 * the icon in the header; a direct search, the trip back from a Perfil and
 * the empty Feed, whose suggestions are the way in (#929), open it. */
export function FriendsLanding({
  person,
  query,
  searchOpen,
  people,
  tabs,
  heading,
  children,
}: {
  /** Her slug, for her follows. */
  person: string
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
      search={
        <>
          <FriendsMenu person={person} />
          <FriendsRows person={person} />
          <SearchFold key={query} open={searchOpen}>
            {people}
          </SearchFold>
        </>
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

/** Her follows, the Pessoas and Bloqueados, which Você's rows no longer hold
 * (#2972). */
const rowsOf = (person: string) => [
  { href: `${perfil(person)}/seguindo`, label: friends.following },
  { href: `${perfil(person)}/seguidores`, label: friends.followers },
  { href: '/pessoas', label: friends.people },
  { href: BLOCKED_PATH, label: friends.blocked },
]

/** The same rows open under the title, beside the Feed (#2962). */
const FriendsRows = ({ person }: { person: string }) => (
  <div className="hidden pt-6 min-[900px]:block">
    <LinkList items={rowsOf(person)} />
  </div>
)

/** The ⋯ beside the search, where there is no room for the rows. */
function FriendsMenu({ person }: { person: string }) {
  return (
    <div className="absolute top-0 right-[33px] min-[900px]:hidden">
      <RowMenu label={friends.more}>
        {rowsOf(person).map(({ href, label }) => (
          <AppLink key={href} href={href} className={MENU_ROW}>
            {label}
          </AppLink>
        ))}
      </RowMenu>
    </div>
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
        // The glyph, not its 44px, ends on the margin.
        className="absolute top-0 -right-[11px] flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-brand-ink transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden"
      >
        <Icon name="search" size={22} className="group-open:hidden" />
        <Icon name="close" size={22} className="hidden group-open:inline" />
      </summary>
      <div className="pt-4">{children}</div>
    </details>
  )
}
