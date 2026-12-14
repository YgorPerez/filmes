import type {
  WriteupCard,
  WriteupsScreenPage,
} from '#/platform/public-writeups'
import { EmptyState } from './ds/empty-state'
import { SegmentedLinks } from './ds/segmented-links'
import { CARD_ROW, FeedRow } from './feed'
import { FEED_WORDS } from './follow.copy'
import type { MorePages } from './kit/more-button'
import { LoadMoreFoot, PagedList } from './kit/paged-list'
import { WRITEUPS } from './writeups.copy'

// Amigos' two tabs and its Resenhas (#1680, map #1676). Seguindo is the
// Feed; Resenhas the public watches with what she thought (the Diário's
// Resenhas became them, #1744), from anyone whose Perfil she sees
// (`publicWriteups`, #1679), as the Feed's cards: who, the film, the Nota,
// the text (folded behind its Spoiler), the Curtidas and comments, and the
// way to the watch's page. "Populares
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

const keyOf = (item: WriteupCard) => item.watch.target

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
        keyOf={keyOf}
        itemId={(item) => `resenha-${keyOf(item)}`}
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
