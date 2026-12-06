import type { FollowList } from '@filmes/engine'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { PageHead } from './kit/page-head'
import { FOLLOW_LIST } from './follow.copy'

// `/u/<handle>/seguidores` and `/u/<handle>/seguindo` (#599, map #459):
// who follows a Perfil, or whom it follows, newest first and 50 a page,
// each name a link to her Perfil with the day the follow began. The engine
// already left out every Perfil the visitor may not see.

export type FollowListSide = 'followers' | 'following'

export function FollowListScreen({
  side,
  handle,
  name,
  list,
}: {
  side: FollowListSide
  handle: string
  name: string
  list: FollowList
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
        <ul className="flex flex-col">
          {list.people.map((person) => (
            <li
              key={person.handle}
              className="flex flex-wrap items-baseline justify-between gap-x-md border-t border-rule py-lg"
            >
              <a
                href={`/u/${person.handle}`}
                className="font-display text-row-title text-ink underline-offset-3 hover:underline"
              >
                {person.name}
              </a>
              <span className="text-meta text-ink-2 tabular-nums">
                {FOLLOW_LIST.since(shortDate(person.since))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {(list.page > 1 || list.more) && (
        <Pages side={side} handle={handle} page={list.page} more={list.more} />
      )}
    </main>
  )
}

function Pages({
  side,
  handle,
  page,
  more,
}: {
  side: FollowListSide
  handle: string
  page: number
  more: boolean
}) {
  const path = `/u/${handle}/${side === 'followers' ? 'seguidores' : 'seguindo'}`
  const at = (n: number) => (n === 1 ? path : `${path}?pagina=${n}`)
  const link = buttonVariants({ variant: 'option' })
  return (
    <nav aria-label={FOLLOW_LIST.pages} className="flex flex-wrap gap-md">
      {page > 1 && (
        <a href={at(page - 1)} rel="prev" className={link}>
          {FOLLOW_LIST.newer}
        </a>
      )}
      {more && (
        <a href={at(page + 1)} rel="next" className={link}>
          {FOLLOW_LIST.older}
        </a>
      )}
    </nav>
  )
}
