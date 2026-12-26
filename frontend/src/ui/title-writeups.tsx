import { TITLE_PAGE } from '@filmes/finder/title-page'
import type {
  TitleWriteupsPage,
  TitleWriteupsView,
  TitleWriteupView,
} from '@filmes/finder/title-page'
import {
  shownWriteups,
  withPage,
  type WriteupsRead,
} from '@filmes/finder/writeup-pages'
import { excerpt } from '@filmes/finder/excerpt'
import { reportFailure } from '@filmes/finder/failure-report'
import { useEffect, useRef, useState } from 'react'
import { readTitleWriteups } from '#/content/title-writeups'
import { watchPagePath } from '#/content/person-action'
import { shortDate } from './dates'
import { AppLink } from './ds/button'
import { Stars } from './ds/stars'
import { Answers, LoadMoreFoot, SpoilerFold } from './feed'
import { FEED, REACTIONS } from './social-labels'

// Resenhas (#3832, spec #3810), on the page of a film and of a series, for whoever opens it: what was written of it in
// the Finder, under the rule of the Resenhas tab (`titleWriteups`). The first few come with the page; the rest, a page
// at a time, when asked. Each has its author, the day, her Nota, the start of the text (folded with a Spoiler), the
// Curtida and the way to its own page. With none, no section.

/** A page of the title's Resenhas after `cursor`; null when it failed. */
export type LoadWriteups = (
  id: string,
  cursor?: string,
) => Promise<TitleWriteupsPage | null>

const readPage: LoadWriteups = (id, cursor) =>
  readTitleWriteups({ data: { id, cursor } })

const LINK =
  'inline-flex min-h-11 items-center text-fg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const TEXT =
  'max-w-[65ch] text-body-m text-pretty break-words whitespace-pre-line'

/** The Resenhas in sight, and the way to the ones after them. */
function useWriteups(id: string, first: TitleWriteupsView, load: LoadWriteups) {
  const [read, setRead] = useState<WriteupsRead>()
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle')
  const { cursor, ...shown } = shownWriteups(first, read)
  const more = async () => {
    setStatus('loading')
    try {
      const page = await load(id, cursor)
      if (!page) return setStatus('failed')
      setRead(withPage(first, shown.items, page))
      setStatus('idle')
    } catch (error) {
      reportFailure({ operation: 'page', error })
      setStatus('failed')
    }
  }
  return { ...shown, status, more }
}

export function TitleWriteups({
  id,
  writeups,
  load = readPage,
}: {
  /** The title's. */
  id: string
  writeups: TitleWriteupsView
  load?: LoadWriteups
}) {
  const { items, hasMore, opened, status, more } = useWriteups(
    id,
    writeups,
    load,
  )
  // The button leaves with the last page: the focus goes on to the first
  // Resenha it brought.
  const list = useRef<HTMLUListElement>(null)
  const [focusOn, setFocusOn] = useState<number>()
  const focused = useRef<number>(undefined)
  useEffect(() => {
    if (focusOn === undefined || focused.current === focusOn) return
    if (!items[focusOn]) return
    focused.current = focusOn
    list.current?.children[focusOn]
      ?.querySelector<HTMLElement>('a[href]')
      ?.focus()
  }, [items, focusOn])
  const { title, all } = TITLE_PAGE.writeups
  return (
    <section id="resenhas" aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-title-m">{title}</h2>
      <ul ref={list} className="flex flex-col">
        {items.map((item) => (
          <Writeup key={item.target} item={item} />
        ))}
      </ul>
      {hasMore && (
        <LoadMoreFoot
          more={{
            more,
            loading: status === 'loading',
            failed: status === 'failed',
          }}
          words={{
            more: opened ? FEED.more : all(writeups.total),
            loading: FEED.loading,
            failed: FEED.failed,
          }}
          onMore={() => {
            setFocusOn(items.length)
            void more()
          }}
        />
      )}
    </section>
  )
}

function Writeup({ item }: { item: TitleWriteupView }) {
  const { person, counts, hidden } = item
  const href = watchPagePath(person.handle, item)
  // Her heart, given here: the page read again brings it counted.
  const [given, setGiven] = useState<boolean>()
  const before = counts.hearted
  const now =
    before === undefined || given === undefined
      ? counts
      : {
          ...counts,
          hearted: given,
          hearts: counts.hearts + Number(given) - Number(before),
        }
  const text = excerpt(item.text)
  const { of, whole, open, when } = TITLE_PAGE.writeups
  const words = text === item.text ? open : whole
  const body = <p className={TEXT}>{text}</p>
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3">
      {hidden && (
        <p className="text-caption text-fg-2">
          {REACTIONS.hidden(shortDate(hidden.on), hidden.reason)}
        </p>
      )}
      <p className="text-caption text-fg-2">
        <AppLink
          href={`/u/${encodeURIComponent(person.handle)}`}
          className={`${LINK} text-control-m`}
        >
          {person.name}
        </AppLink>{' '}
        <span className="tabular-nums">{when(item)}</span>
      </p>
      {item.rating !== null && (
        <p>
          <Stars rating={item.rating} className="text-control-s text-fg" />
        </p>
      )}
      {item.spoiler ? (
        <SpoilerFold
          className="text-body-m"
          summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
        >
          {body}
        </SpoilerFold>
      ) : (
        body
      )}
      <div className="flex flex-wrap items-center gap-x-4">
        <Answers
          item={{ counts: now, target: item.target }}
          href={href}
          back={href}
          onHeart={(_, hearted) => setGiven(hearted)}
        />
        <AppLink
          href={href}
          aria-label={of(words, person.name)}
          className={`${LINK} text-control-s`}
        >
          {words}
        </AppLink>
      </div>
    </li>
  )
}
