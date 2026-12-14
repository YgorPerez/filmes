import { AppLink } from './ds/button'
import type { ReactNode } from 'react'
import { publicListPath } from '#/content/household-form'
import { diaryEntryPath, watchedPath } from '#/content/reaction-form'
import type {
  FeedCard,
  FeedScreenPage,
  WatchedCard,
  WatchedRow,
  WriteupCard,
  WriteupsScreenPage,
} from '#/platform/feed'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import {
  MoreButton,
  type MorePages,
  LoadMoreFoot,
  PagedList,
  SocialPage,
} from './social-page'
import { Poster } from './ds/poster'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { excerpt } from './excerpt'
import { SpoilerFold } from './spoiler-fold'
import { Icon } from './ds/icons'
import { PROFILE, FEED, FEED_WORDS, WATCHED, WRITEUPS } from './social-labels'
import { PosterCard } from './ds/poster-card'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { SegmentedLinks } from './ds/segmented-links'

// `/feed` (#599, map #459; redesigned for the phone in #993, map #985):
// what the Pessoas she follows left public in the Diário and the Listas
// they made or changed, newest first (`feed`, #598). Each row is the
// poster, who did what and when, the title, her Nota, the start of her
// Resenha (folded when it has a Spoiler), its Curtidas and comments, and
// the way to it: the poster, the title and the button open the entry's
// own page, where she hearts and comments, or the Lista's (#1039).
// The list grows as it scrolls (#895): the next page comes as its end
// nears the screen, and the button at the foot asks for it by hand. The
// people search (#929) sits under the title, empty Feed or not; on the
// empty one it also suggests the Pessoas of her Sessões and Casas. The
// film a Sessão chose is on the timeline too, on the night of the Sessão,
// naming her and the film only (#1681, map #1676), and under the timeline
// "Também viram" has what they watched without a day.

/** A row before it is measured: the poster's height and its margins. */
const CARD_ROW = 132

const keyOf = (item: FeedCard) =>
  item.kind === 'diary'
    ? `d-${item.entry.id}`
    : item.kind === 'list'
      ? `l-${item.list.id}`
      : `s-${item.pick.id}`

export function FeedScreen({
  page,
  more,
  people,
  watched,
}: {
  /** "Também viram" (#1681), under the timeline. */
  watched?: readonly WatchedRow[]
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
      <FeedList page={page} more={more} watched={watched} />
    </SocialPage>
  )
}

/** The Feed's cards, growing as they scroll, or the empty Feed: the
 * screen's body, and Amigos' too, under its row of places (#1456). */
export function FeedList({
  page,
  more,
  watched = [],
}: {
  page: FeedScreenPage
  more?: MorePages
  /** "Também viram" (#1681), under the timeline. */
  watched?: readonly WatchedRow[]
}) {
  const { items, next } = page
  if (items.length === 0)
    return watched.length > 0 ? (
      <AlsoWatched rows={watched} />
    ) : (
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
      <AlsoWatched rows={watched} />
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
        {item.kind === 'diary' && <Entry item={item} />}
        {item.kind === 'list' && <List item={item} />}
        {item.kind === 'session' && item.pick.rating !== null && (
          <Rating rating={item.pick.rating} />
        )}
        {counts && (counts.hearts > 0 || counts.comments > 0) && (
          <p className="flex items-center gap-1.5 text-caption text-fg-2 tabular-nums">
            <Icon name="heart" size={16} />
            {PROFILE.diary.reactions(counts.hearts, counts.comments)}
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
  if (item.kind === 'session')
    return (
      <span className="tabular-nums">
        {WATCHED.pick.on(shortDate(item.pick.day))}
      </span>
    )
  if (item.kind === 'list')
    return (
      <>
        · <span className="tabular-nums">{shortDate(item.at)}</span>
      </>
    )
  const { watched } = item.entry
  return watched === null ? (
    <>
      · <span>{FEED.forgot}</span>
    </>
  ) : (
    <span className="tabular-nums">{FEED.on(shortDate(watched))}</span>
  )
}

const titleOf = (item: FeedCard) =>
  item.kind === 'diary'
    ? item.entry.title
    : item.kind === 'list'
      ? item.list.title
      : item.pick.title

/** The page the card opens: the entry's, the Lista's or her mark of the
 * Sessão's film (#1682). */
const hrefOf = (item: FeedCard) =>
  item.kind === 'diary'
    ? diaryEntryPath(item.person.handle, item.entry.id)
    : item.kind === 'list'
      ? publicListPath(item.person.handle, item.list.id)
      : watchedPath(item.person.handle, item.pick.film)

const headline = (item: FeedCard) => {
  const { name } = item.person
  if (item.kind === 'session') return FEED.watched(name)
  if (item.kind === 'list')
    return item.list.created ? FEED.newList(name) : FEED.changedList(name)
  return item.entry.rewatched ? FEED.rewatched(name) : FEED.watched(name)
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

function Entry({ item }: { item: Extract<FeedCard, { kind: 'diary' }> }) {
  const { entry } = item
  return (
    <>
      {entry.rating !== null && <Rating rating={entry.rating} />}
      {entry.writeup !== null &&
        (entry.spoiler ? (
          <SpoilerFold
            className="text-body-m"
            summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
          >
            <p className="text-pretty break-words whitespace-pre-line">
              {excerpt(entry.writeup)}
            </p>
          </SpoilerFold>
        ) : (
          <p className="text-body-m text-pretty break-words whitespace-pre-line">
            {excerpt(entry.writeup)}
          </p>
        ))}
    </>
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

// What she watched outside the Diário (#1681, map #1676): every film of a
// Perfil whose switch is on, with her Nota. On the Feed, "Também viram"
// sits under the timeline: one row of posters per Pessoa she follows, her
// newest first, and "Beto viu mais 812 filmes" to the rest on her Perfil.
// On the Perfil, "Já viu" is a grid of posters after the Diário, a page at
// a time. Each poster opens her mark of the film (`/u/<slug>/viu/<id>`,
// #1682), with a badge when someone hearted or commented it.

/** One film she watched: the poster, the title, her Nota (or the year)
 * and the badge of its Curtidas and comments. */
function WatchedFilmCard({
  handle,
  film,
}: {
  handle: string
  film: WatchedCard
}) {
  const { counts } = film
  return (
    <PosterCard
      href={watchedPath(handle, film.film)}
      film={{ title: film.title, year: film.year, posterUrl: film.poster }}
      facts={
        film.rating === null
          ? film.year === null
            ? ''
            : String(film.year)
          : WATCHED.rating(film.rating)
      }
      badge={
        counts && (
          <>
            <Icon name="heart" size={14} />
            <span aria-hidden="true">{counts.hearts + counts.comments}</span>
            <span className="sr-only">
              {WATCHED.reactions(counts.hearts, counts.comments)}
            </span>
          </>
        )
      }
    />
  )
}

/** "Também viram" under the Feed's timeline: nothing without a row. */
function AlsoWatched({ rows }: { rows: readonly WatchedRow[] }) {
  if (rows.length === 0) return null
  return (
    <section
      aria-labelledby="tambem-viram"
      className="flex flex-col gap-6 pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="tambem-viram" className="text-overline text-fg-2 uppercase">
          {WATCHED.alsoWatched.title}
        </h2>
        <p className="text-body-m text-fg-2">{WATCHED.alsoWatched.lead}</p>
      </div>
      {rows.map((row) => (
        <div key={row.person.handle} className="flex flex-col gap-2">
          <ShelfRow title={row.person.name}>
            {row.films.map((film) => (
              <ShelfItem key={film.film}>
                <WatchedFilmCard handle={row.person.handle} film={film} />
              </ShelfItem>
            ))}
          </ShelfRow>
          {row.total > row.films.length && (
            <AppLink
              href={`/u/${encodeURIComponent(row.person.handle)}#ja-viu`}
              className="tap-target self-start text-body-m text-fg underline underline-offset-3"
            >
              {WATCHED.alsoWatched.more(
                row.person.name,
                row.total - row.films.length,
              )}
            </AppLink>
          )}
        </div>
      ))}
    </section>
  )
}

/** The Perfil's "Já viu": the grid of her films, how many there are and
 * the button to the next page; `note` instead when there is nothing to
 * show but something to say (her own switch off). */
export function ProfileWatched({
  handle,
  films,
  total,
  hasMore,
  more,
  note,
}: {
  handle: string
  films: readonly WatchedCard[]
  total: number
  hasMore: boolean
  more?: MorePages
  note?: ReactNode
}) {
  if (films.length === 0 && note === undefined) return null
  return (
    <section
      id="ja-viu"
      aria-labelledby="ja-viu-titulo"
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <h2
        id="ja-viu-titulo"
        className="flex items-baseline justify-between gap-2 px-1 text-overline text-fg-2 uppercase"
      >
        {WATCHED.section.title}
        {total > 0 && (
          <span className="text-caption normal-case tabular-nums">
            {WATCHED.section.count(total)}
          </span>
        )}
      </h2>
      {films.length === 0 ? (
        <p className="text-body-m text-fg-2">{note}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
          {films.map((film) => (
            <li key={film.film}>
              <WatchedFilmCard handle={handle} film={film} />
            </li>
          ))}
        </ul>
      )}
      {hasMore && more && (
        <MoreButton
          more={more}
          words={WATCHED.section.pages}
          onMore={more.more}
        />
      )}
    </section>
  )
}

// Amigos' two tabs and its Resenhas (#1680, map #1676). Seguindo is the
// Feed; Resenhas the public entries of the Diário with a Resenha, from
// anyone whose Perfil she sees (`publicWriteups`, #1679), as the Feed's
// cards: who, the film, the Nota, the Resenha (folded behind its Spoiler),
// the Curtidas and comments, and the way to the entry's page. "Populares
// da semana" heads the popular part and "Recentes" the rest. The list
// grows as it scrolls, like the Feed. The tabs are links (`?aba=resenhas`),
// working without the JavaScript.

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

const writeupsKeyOf = (item: WriteupCard) => item.entry.id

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

// The footer with the link to the sources' credits (#292), only where
// someone without the app's tabs lands: `/entrar` and the Session link's
// pages (`/participar`, Como foi). In the app the link is a row of Você
// (#1537); the attributions the sources ask for next to the data
// ("dados: JustWatch", "Fonte: Wikidata") stay where they are.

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
