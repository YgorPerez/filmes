import type { ReactNode } from 'react'
import { publicListPath } from '#/content/list-form'
import { diaryEntryPath, watchedPath } from '#/content/reaction-form'
import type { FeedCard, FeedScreenPage } from '#/platform/feed'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import type { MorePages } from './kit/more-button'
import { Poster } from './ds/poster'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { LoadMoreFoot, PagedList } from './kit/paged-list'
import { excerpt } from './excerpt'
import { Icon } from './ds/icons'
import { PROFILE } from './profile.copy'
import { FEED, FEED_WORDS } from './follow.copy'
import { SocialPage } from './social-page'
import { SpoilerFold } from './kit/spoiler-fold'
import { WATCHED } from './watched-films.copy'

// `/feed` (#599, map #459; redesigned for the phone in #993, map #985):
// what the Pessoas she follows watched and the Listas they made or
// changed, newest first (`feed`, #598). Each row is the
// poster, who did what and when, the title, her Nota, the start of her
// Resenha (folded when it has a Spoiler), its Curtidas and comments, and
// the way to it: the poster, the title and the button open the entry's
// own page, where she hearts and comments, or the Lista's (#1039).
// The list grows as it scrolls (#895): the next page comes as its end
// nears the screen, and the button at the foot asks for it by hand. The
// people search (#929) sits under the title, empty Feed or not; on the
// empty one it also suggests the Pessoas of her Sessões and Casas. Since
// #1746 (map #1740) the timeline is their Histórico: every watch, on the
// day watched, the days of an import gathered into one card that opens the
// list of its films, and a Sessão's film with who watched with her.

/** A row before it is measured: the poster's height and its margins. */
export const CARD_ROW = 132

const keyOf = (item: FeedCard) => {
  switch (item.kind) {
    case 'diary':
      return `d-${item.entry.id}`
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
 * screen's body, and Amigos' too, under its row of places (#1456). */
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
export function FeedRow({ item }: { item: FeedCard }) {
  const { person, counts } = item
  const title = titleOf(item)
  const href = hrefOf(item)
  return (
    <>
      {/* The title is the link a screen reader hears. */}
      <a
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
      </a>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-caption text-fg-2">
          <a
            href={`/u/${person.handle}`}
            className="tap-target font-semibold text-fg underline-offset-3 hover:underline"
          >
            {headline(item)}
          </a>{' '}
          <When item={item} />
        </p>
        <h2 className="text-title-s text-balance font-stretch-semi-condensed">
          <a
            href={href}
            className="tap-target text-fg underline-offset-3 hover:underline"
          >
            {title}
          </a>
        </h2>
        {item.kind === 'diary' && (
          <Said
            rating={item.entry.rating}
            text={item.entry.writeup}
            spoiler={item.entry.spoiler}
          />
        )}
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
            {PROFILE.diary.reactions(counts.hearts, counts.comments)}
          </p>
        )}
        {item.kind !== 'imports' && (
          <a
            href={href}
            className={buttonClass({
              variant: 'quiet',
              className: '-ml-2 self-start',
            })}
          >
            {item.kind === 'list' ? FEED.seeList : FEED.seeEntry}
          </a>
        )}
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
    case 'diary':
      return <Day day={item.entry.watched} />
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
    case 'diary':
      return item.entry.title
    case 'list':
      return item.list.title
    case 'imports':
      return FEED.importTitle(item.watches.map((watch) => watch.title))
    default:
      return item.watch.title
  }
}

/** A watch's page: its Diário entry's, else her mark of the film (#1682). */
const watchPath = (handle: string, watch: { target: string; film: string }) =>
  watch.target.startsWith('diary:')
    ? diaryEntryPath(handle, watch.target.slice('diary:'.length))
    : watchedPath(handle, watch.film)

/** The page the card opens: the entry's, the Lista's, the watch's; an
 * import day's first film. */
const hrefOf = (item: FeedCard) => {
  const { handle } = item.person
  switch (item.kind) {
    case 'diary':
      return diaryEntryPath(handle, item.entry.id)
    case 'list':
      return publicListPath(handle, item.list.id)
    case 'imports':
      return watchedPath(handle, item.watches[0]?.film ?? '')
    default:
      return watchPath(handle, item.watch)
  }
}

const headline = (item: FeedCard) => {
  const { name } = item.person
  switch (item.kind) {
    case 'list':
      return item.list.created ? FEED.newList(name) : FEED.changedList(name)
    case 'imports':
      return FEED.watchedMany(name, item.watches.length)
    case 'diary':
      return item.entry.rewatched ? FEED.rewatched(name) : FEED.watched(name)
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
            <a
              href={watchPath(item.person.handle, watch)}
              className="tap-target text-fg underline-offset-3 hover:underline"
            >
              {watch.title}
            </a>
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
