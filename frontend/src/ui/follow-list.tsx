import type { FollowPerson } from '@filmes/engine'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import type { MorePages } from './kit/more-button'
import { PageHead } from './kit/page-head'
import { PagedList } from './kit/paged-list'
import { FOLLOW_LIST } from './follow.copy'

// `/u/<handle>/seguidores` and `/u/<handle>/seguindo` (#599, map #459):
// who follows a Perfil, or whom it follows, newest first, growing as it
// scrolls (#895), each name a link to her Perfil with the day the follow began. The engine
// already left out every Perfil the visitor may not see.

export type FollowListSide = 'followers' | 'following'

/** The people on the pages read so far (#895). */
export type FollowListView = {
  /** How many the visitor may see, over every page. */
  readonly total: number
  readonly people: readonly FollowPerson[]
  /** Whether a page comes after the last one read. */
  readonly more: boolean
}

/** A name before it is measured: one line and its margins. */
const PERSON_ROW = 64

export function FollowListScreen({
  side,
  handle,
  name,
  list,
  more,
}: {
  side: FollowListSide
  handle: string
  name: string
  list: FollowListView
  /** The next page; none, the list holds what it has. */
  more?: MorePages
}) {
  const copy = FOLLOW_LIST[side]
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <header className="flex flex-col gap-md">
        <PageHead
          title={copy.title(name)}
          lead={FOLLOW_LIST.total(list.total)}
        />
        <a
          href={`/u/${handle}`}
          className={buttonVariants({ variant: 'link' })}
        >
          {FOLLOW_LIST.back(name)}
        </a>
      </header>
      {list.people.length === 0 ? (
        <p className="text-ink-2">{copy.empty(name)}</p>
      ) : (
        <PagedList
          items={list.people}
          keyOf={(person) => person.handle}
          itemId={(person) => `pessoa-${person.handle}`}
          label={copy.title(name)}
          itemClassName="flex flex-wrap items-baseline justify-between gap-x-md border-t border-rule py-lg"
          estimateRow={PERSON_ROW}
          more={more}
          hasMore={list.more}
          words={FOLLOW_LIST.pages}
          renderItem={(person) => (
            <>
              <a
                href={`/u/${person.handle}`}
                className="font-display text-row-title text-ink underline-offset-3 hover:underline"
              >
                {person.name}
              </a>
              <span className="text-meta text-ink-2 tabular-nums">
                {FOLLOW_LIST.since(shortDate(person.since))}
              </span>
            </>
          )}
        />
      )}
    </main>
  )
}
