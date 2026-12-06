import { useState, type MouseEvent } from 'react'
import { publicListPath } from '#/content/list-form'
import type { FeedCard, FeedScreenPage } from '#/platform/feed'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { FilmCover } from './kit/film-cover'
import { PageHead } from './kit/page-head'
import { Alert } from './kit/status'
import { excerpt } from './excerpt'
import { FEED } from './follow.copy'

// `/feed` (#599, map #459): what the Pessoas she follows left public in
// the Diário and the Listas they made or changed, newest first (`feed`,
// #598). Each card has the poster, who and what, her Nota, the start of
// her Resenha (folded when it has a Spoiler) and a link to her Perfil at
// the entry. "Carregar mais" is a link to the next page (`?antes=`) that,
// once the JavaScript is in, adds the page under this one instead. With no
// one followed, a hint on how to follow; no suggested accounts.

export function FeedScreen({
  page,
  loadMore,
}: {
  page: FeedScreenPage
  /** The page after `before`; without it, "Carregar mais" is only a link. */
  loadMore?: (before: string) => Promise<FeedScreenPage | null>
}) {
  // The pages "Carregar mais" added under this one, and the last one's
  // `next` (undefined while none was added).
  const [later, setLater] = useState<readonly FeedCard[]>([])
  const [laterNext, setLaterNext] = useState<string | null>()
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const items = [...page.items, ...later]
  const next = laterNext === undefined ? page.next : laterNext
  const more = async (before: string) => {
    if (loadMore === undefined) return
    setState('loading')
    const after = await loadMore(before).catch(() => null)
    if (after === null) return setState('failed')
    setLater((shown) => [...shown, ...after.items])
    setLaterNext(after.next)
    setState('idle')
  }
  /** With the JavaScript, the link adds the page here instead. */
  const onMore = (event: MouseEvent<HTMLAnchorElement>) => {
    if (loadMore === undefined || next === null) return
    event.preventDefault()
    if (state !== 'loading') void more(next)
  }
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <PageHead title={FEED.title} lead={FEED.lead} />
      {items.length === 0 ? (
        <section className="flex flex-col gap-sm">
          <h2 className="font-display text-title">{FEED.empty.title}</h2>
          <p className="text-ink-2 text-pretty">{FEED.empty.body}</p>
        </section>
      ) : (
        <ol className="flex flex-col">
          {items.map((item) => (
            <Card
              key={
                item.kind === 'diary'
                  ? `d-${item.entry.id}`
                  : `l-${item.list.id}`
              }
              item={item}
            />
          ))}
        </ol>
      )}
      {state === 'failed' && <Alert>{FEED.failed}</Alert>}
      {next !== null ? (
        <a
          href={`/feed?antes=${encodeURIComponent(next)}`}
          aria-disabled={state === 'loading' || undefined}
          onClick={onMore}
          className={`${buttonVariants({ variant: 'option' })} self-start`}
        >
          {state === 'loading' ? FEED.loading : FEED.more}
        </a>
      ) : (
        items.length > 0 && <p className="text-meta text-ink-2">{FEED.end}</p>
      )}
    </main>
  )
}

function Card({ item }: { item: FeedCard }) {
  const { person } = item
  const title = item.kind === 'diary' ? item.entry.title : item.list.title
  const href =
    item.kind === 'diary'
      ? `/u/${person.handle}#diario-${item.entry.id}`
      : publicListPath(person.handle, item.list.id)
  return (
    <li className="grid grid-cols-[64px_1fr] gap-lg border-t border-rule py-lg">
      <FilmCover
        poster={item.poster}
        title={title}
        sizes="64px"
        small
        className="w-full"
      />
      <div className="flex min-w-0 flex-col gap-xs">
        <p className="text-meta text-ink-2">
          <a
            href={`/u/${person.handle}`}
            className="font-semibold text-ink underline-offset-3 hover:underline"
          >
            {headline(item)}
          </a>{' '}
          · <span className="tabular-nums">{shortDate(item.at)}</span>
        </p>
        <h2 className="font-display text-row-title text-balance">{title}</h2>
        {item.kind === 'diary' ? <Entry item={item} /> : <List item={item} />}
        <a href={href} className={buttonVariants({ variant: 'link' })}>
          {item.kind === 'diary' ? FEED.seeEntry : FEED.seeList}
        </a>
      </div>
    </li>
  )
}

const headline = (item: FeedCard) => {
  const { name } = item.person
  if (item.kind === 'list')
    return item.list.created ? FEED.newList(name) : FEED.changedList(name)
  return item.entry.rewatched ? FEED.rewatched(name) : FEED.watched(name)
}

function Entry({ item }: { item: Extract<FeedCard, { kind: 'diary' }> }) {
  const { entry } = item
  return (
    <>
      {entry.rating !== null && (
        <p
          aria-label={FEED.ratingLabel(entry.rating)}
          className="text-meta text-ink-2 tabular-nums"
        >
          {FEED.rating(entry.rating)}
        </p>
      )}
      {entry.writeup !== null &&
        (entry.spoiler ? (
          <details className="text-evidence">
            <summary className="min-h-touch cursor-pointer content-center text-ink-2 underline underline-offset-3">
              {FEED.spoiler}
            </summary>
            <p className="text-pretty break-words whitespace-pre-line">
              {excerpt(entry.writeup)}
            </p>
          </details>
        ) : (
          <p className="text-evidence text-pretty break-words whitespace-pre-line">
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
      <p className="text-meta text-ink-2">
        {FEED.films(list.films)}
        {list.ranked && ` · ${FEED.ranked}`}
      </p>
      {list.description !== null && (
        <p className="text-evidence text-pretty break-words">
          {excerpt(list.description)}
        </p>
      )}
      {list.preview.length > 0 && (
        <p className="text-meta text-ink-2">
          {list.preview.map((film) => film.title).join(' · ')}
        </p>
      )}
    </>
  )
}
