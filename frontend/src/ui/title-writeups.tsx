import { reportFailure } from '@filmes/finder/failure-report'
import { directionOf } from '@filmes/finder/outside-reviews'
import { withHeart, writeupCard } from '@filmes/finder/review-card'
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
import { personColors } from '@filmes/engine/person-colors'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { readTitleWriteups } from '#/content/title-writeups'
import { watchPagePath } from '#/content/person-action'
import { Avatar } from './ds/avatar'
import { AppLink } from './ds/button'
import { Sheet } from './ds/sheet'
import { StarRow } from './ds/star-row'
import { Answers, LoadMoreFoot, type OnHeart } from './feed'
import { SECTION_IDS } from './film-sections'
import { PreviewCard, PreviewSection } from './preview-section'
import { REVIEW_CARD, ReviewCard } from './review-card'
import { FEED } from './social-labels'

// Resenhas do Finder (#3832, spec #3810), on the page of a film and of a series, for whoever opens it: what was written
// of it in the Finder, under the rule of the Resenhas tab (`titleWriteups`). The first few come with the page, as a rail
// of cards (#4536), and each opens whole in a sheet, with the Curtida and the way to its own page. "Ver tudo" has all of
// them, a page at a time. With none, no section.

/** A page of the title's Resenhas after `cursor`; null when it failed. */
export type LoadWriteups = (
  id: string,
  cursor?: string,
) => Promise<TitleWriteupsPage | null>

const readPage: LoadWriteups = (id, cursor) =>
  readTitleWriteups({ data: { id, cursor } })

const LINK =
  'inline-flex min-h-11 items-center text-fg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const WORDS = TITLE_PAGE.writeups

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
  return { ...shown, total: first.total, status, more }
}

/** The hearts she gave or took here, by target: the page read again brings
 * them counted. */
type Hearts = Readonly<Record<string, boolean>>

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
  const read = useWriteups(id, writeups, load)
  const [hearts, setHearts] = useState<Hearts>({})
  const onHeart: OnHeart = (target, hearted) =>
    setHearts((now) => ({ ...now, [target]: hearted }))
  const { items } = writeups
  // The one of the sheet stays while the sheet closes.
  const [target, choose] = useState<string>()
  const [open, setOpen] = useState(false)
  const chosen = items.find((item) => item.target === target)
  return (
    <PreviewSection
      id={SECTION_IDS.writeups}
      words={WORDS}
      query={{ queryKey: ['resenhas', id], initialData: items }}
      card={REVIEW_CARD}
      sheet={
        writeups.total > items.length
          ? () => <AllWriteups read={read} hearts={hearts} onHeart={onHeart} />
          : undefined
      }
      below={() =>
        chosen && (
          <Sheet
            open={open}
            onClose={() => setOpen(false)}
            title={WORDS.by(chosen.person.name)}
            size="tall"
          >
            <div className="pb-6">
              <Writeup item={chosen} hearts={hearts} onHeart={onHeart} />
            </div>
          </Sheet>
        )
      }
    >
      {/* Of the page as it is now, which is read again after a heart. */}
      {() =>
        items.map((item) => (
          <PreviewCard key={item.target}>
            <ReviewCard
              review={writeupCard(item)}
              face={<Face person={item.person} />}
              onOpen={() => {
                choose(item.target)
                setOpen(true)
              }}
            />
          </PreviewCard>
        ))
      }
    </PreviewSection>
  )
}

/** All of them, in the sheet of "Ver tudo", which asks for the ones the page
 * did not bring. A Spoiler has a lock of its own here. */
function AllWriteups({
  read: { items, hasMore, opened, total, status, more },
  hearts,
  onHeart,
}: {
  read: ReturnType<typeof useWriteups>
  hearts: Hearts
  onHeart: OnHeart
}) {
  const start = useEffectEvent(() => {
    if (!opened && status !== 'loading') void more()
  })
  useEffect(() => start(), [])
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
  return (
    <div className="flex flex-col gap-3 pb-6">
      <ul ref={list} className="flex flex-col">
        {items.map((item) => (
          <li
            key={item.target}
            className="border-t border-line py-4 first:border-t-0 first:pt-0"
          >
            <Writeup
              item={item}
              hearts={hearts}
              onHeart={onHeart}
              covered={item.spoiler}
            />
          </li>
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
            more: opened ? WORDS.more : WORDS.all(total),
            loading: FEED.loading,
            failed: WORDS.failed,
          }}
          onMore={() => {
            setFocusOn(items.length)
            void more()
          }}
        />
      )}
    </div>
  )
}

const Face = ({ person }: { person: TitleWriteupView['person'] }) => (
  <Avatar
    bar
    person={{
      name: person.name,
      initial: person.name.slice(0, 1).toUpperCase(),
      color: personColors([person.handle]).get(person.handle) ?? 1,
      ...(person.avatar && { id: person.avatar }),
    }}
  />
)

/** A whole one, in a sheet. */
function Writeup({
  item,
  hearts,
  onHeart,
  covered = false,
}: {
  item: TitleWriteupView
  hearts: Hearts
  onHeart: OnHeart
  /** A Spoiler that no tap opened yet. */
  covered?: boolean
}) {
  const { person, rating, target } = item
  const { day, notice } = writeupCard(item)
  const [uncovered, uncover] = useState(false)
  // The button goes with its press: the focus goes on to what it opened.
  const text = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (uncovered) text.current?.focus()
  }, [uncovered])
  const href = watchPagePath(person.handle, item)
  return (
    <article className="flex flex-col gap-2">
      {notice && <p className="text-caption text-fg-2">{notice}</p>}
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="flex shrink-0">
          <Face person={person} />
        </span>
        <p className="min-w-0 text-caption text-fg-2">
          <AppLink
            href={`/u/${encodeURIComponent(person.handle)}`}
            className={`${LINK} min-w-11 text-control-m`}
          >
            {person.name}
          </AppLink>{' '}
          <span className="tabular-nums">{day}</span>
        </p>
      </div>
      {rating !== null && <StarRow rating={rating} />}
      {covered && !uncovered ? (
        <button
          type="button"
          className={`${LINK} cursor-pointer self-start text-body-m underline`}
          onClick={() => uncover(true)}
        >
          {TITLE_PAGE.showSpoiler}
        </button>
      ) : (
        <p
          ref={text}
          tabIndex={-1}
          dir={directionOf(item.text)}
          className="max-w-[65ch] text-body-m text-pretty break-words whitespace-pre-line outline-none"
        >
          {item.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4">
        <Answers
          item={{ counts: withHeart(item.counts, hearts[target]), target }}
          href={href}
          back={href}
          onHeart={onHeart}
        />
        <AppLink
          href={href}
          aria-label={WORDS.of(WORDS.open, person.name)}
          className={`${LINK} text-control-s`}
        >
          {WORDS.open}
        </AppLink>
      </div>
    </article>
  )
}
