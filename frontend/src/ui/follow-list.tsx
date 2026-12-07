import type { FollowPerson } from '@filmes/engine'
import { shortDate } from './dates'
import { EmptyState } from './ds/empty-state'
import { LinkRow } from './ds/link-list'
import type { MorePages } from './kit/more-button'
import { SkeletonText } from './ds/skeleton'
import { LoadMoreFoot, PagedList } from './kit/paged-list'
import { FOLLOW_LIST } from './follow.copy'
import { SocialPage } from './social-page'
import { useBack } from './came-from'
import { ProfileSearch } from './profile-search'

// `/u/<handle>/seguidores` and `/u/<handle>/seguindo` (#599, map #459; on
// the design system in #993): who follows a Perfil, or whom it follows,
// newest first, growing as it scrolls (#895), each a row to her Perfil
// with the day the follow began. The way back to the Perfil sits over the
// title. The engine already left out every Perfil the visitor may not see.

export type FollowListSide = 'followers' | 'following'

/** The people on the pages read so far (#895). */
export type FollowListView = {
  /** How many the visitor may see, over every page. */
  readonly total: number
  readonly people: readonly FollowPerson[]
  /** Whether a page comes after the last one read. */
  readonly more: boolean
}

/** A row before it is measured: one line, its hint and its margins. */
const PERSON_ROW = 62

export function FollowListScreen({
  side,
  handle,
  name,
  list,
  more,
  own = false,
}: {
  side: FollowListSide
  /** Her own lists (#1039): said to her, and, empty, the people search. */
  own?: boolean
  handle: string
  name: string
  list: FollowListView
  /** The next page; none, the list holds what it has. */
  more?: MorePages
}) {
  const theirs = FOLLOW_LIST[side]
  const mine = FOLLOW_LIST.own[side]
  const copy = {
    title: (who: string) => (own ? mine.title : theirs.title(who)),
    empty: (who: string) => (own ? mine.empty : theirs.empty(who)),
    emptyHint: own ? mine.emptyHint : theirs.emptyHint,
  }
  const back = useBack({ href: `/u/${handle}`, label: FOLLOW_LIST.back(name) })
  return (
    <SocialPage
      title={copy.title(name)}
      lead={FOLLOW_LIST.total(list.total)}
      back={back}
    >
      {list.people.length === 0 ? (
        <>
          <EmptyState icon="friends" title={copy.empty(name)}>
            {copy.emptyHint}
          </EmptyState>
          {own && side === 'following' && (
            <ProfileSearch
              query=""
              results={[]}
              suggestions={[]}
              suggest={false}
            />
          )}
        </>
      ) : (
        <PagedList
          items={list.people}
          keyOf={(person) => person.handle}
          itemId={(person) => `pessoa-${person.handle}`}
          label={copy.title(name)}
          className="flex flex-col overflow-hidden rounded-md border border-line bg-raised"
          itemClassName="not-first:border-t not-first:border-line"
          estimateRow={PERSON_ROW}
          more={more}
          hasMore={list.more}
          words={FOLLOW_LIST.pages}
          Foot={LoadMoreFoot}
          renderItem={(person) => (
            <LinkRow
              item={{
                href: `/u/${person.handle}`,
                label: person.name,
                hint: FOLLOW_LIST.since(shortDate(person.since)),
              }}
            />
          )}
        />
      )}
    </SocialPage>
  )
}

/** A follow list while it loads: the title and five rows. */
export function FollowListSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="70%" />} busy>
      <div className="overflow-hidden rounded-md border border-line bg-raised">
        {[0, 1, 2, 3, 4].map((row) => (
          <div
            key={row}
            className="flex min-h-14 flex-col justify-center px-4 py-2.5 not-first:border-t not-first:border-line"
          >
            <SkeletonText width="40%" className="text-title-s" />
            <SkeletonText width="25%" className="text-caption" />
          </div>
        ))}
      </div>
    </SocialPage>
  )
}
