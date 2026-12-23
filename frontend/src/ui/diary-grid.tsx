import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  DIARY,
  dayMark,
  diaryMonths,
  entryLabel,
  type DiaryMonth,
} from '@filmes/finder/diary'
import { seenText, type SeenCounts } from '@filmes/finder/seen-words'
import type { HistorySeries } from '@filmes/finder/social-views'
import { watchPagePath } from '#/content/person-action'
import type { HistoryCard } from '#/platform/lists'
import { Icon } from './ds/icons'
import { Poster } from './ds/poster'
import { Stars } from './ds/stars'
import { LoadMore } from './ds/virtual-grid'
import type { MorePages } from './feed'
import { usePosterImage } from './poster-grid'

// The Diário's posters (#2983, map #2937 D31): what a Pessoa saw, by month, each entry its poster with the day and her
// Nota under it, and the ones without a day in a group after the months. The grid is Explorar's, in the size she chose
// there. `/diario` opens each entry in a sheet (`diary.tsx`); the Perfil leads to the entry's page, where its Curtidas
// are. An entry far from the screen keeps its place and is not drawn (`content-visibility`), so a Diário of thousands
// scrolls as one of ten, and stays one list to the keyboard and to a search in the page.

/** The pages read so far, as one. */
export type DiaryView = {
  series?: readonly HistorySeries[]
  items: readonly HistoryCard[]
  counts: SeenCounts
  /** Whether a page comes after the last one read. */
  more: boolean
}

/** What a poster opens: the entry's sheet, or its page. */
type Opens =
  | { open: (item: HistoryCard) => void; hrefOf?: never }
  | { hrefOf: (item: HistoryCard) => string; open?: never }

/** The room around a card for its focus ring, which the box of an undrawn entry would cut. */
const ITEM =
  '-m-1 min-w-0 scroll-mt-4 p-1 [contain-intrinsic-height:auto_13rem] [content-visibility:auto]'

const CARD =
  'group flex w-full cursor-pointer flex-col gap-1.5 rounded-md text-left font-ui text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const itemId = (item: HistoryCard) => `vez-${item.id.replace(/[^\w-]/g, '-')}`

function Card({ item, sizes }: { item: HistoryCard; sizes: string }) {
  return (
    <>
      <Poster
        src={item.poster}
        title={item.title}
        sizes={sizes}
        className="transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]"
      />
      <span
        aria-hidden="true"
        className="flex h-[1lh] items-center gap-x-2 overflow-hidden text-caption whitespace-nowrap text-fg-2 tabular-nums"
      >
        {item.day !== null && <span>{dayMark(item.day)}</span>}
        {item.rating !== null && (
          <Stars rating={item.rating} className="font-semibold text-fg" />
        )}
        {(item.visibility === 'private' || item.hidden) && (
          <Icon name="lock" size={14} className="ml-auto shrink-0" />
        )}
      </span>
    </>
  )
}

/** A page read adds its entries and leaves the others as they were: the months before it are not drawn again. */
const Month = memo(DrawnMonth, (was, now) => {
  const { items } = now.month
  return (
    was.sizes === now.sizes &&
    was.opens === now.opens &&
    was.month.items.length === items.length &&
    was.month.items.every((item, i) => item === items[i])
  )
})

function DrawnMonth({
  month,
  sizes,
  heading: Heading,
  opens,
}: {
  month: DiaryMonth<HistoryCard>
  sizes: string
  heading: 'h2' | 'h3'
  opens: Opens
}) {
  const id = `mes-${month.key || 'sem-data'}`
  return (
    <section aria-labelledby={id} className="flex flex-col gap-group">
      <Heading id={id} className="text-title-m text-fg">
        {month.title}
      </Heading>
      <ul className="poster-grid">
        {month.items.map((item) => {
          const card = <Card item={item} sizes={sizes} />
          return (
            <li key={item.id} id={itemId(item)} className={ITEM}>
              {opens.hrefOf ? (
                <a
                  href={opens.hrefOf(item)}
                  aria-label={entryLabel(item)}
                  className={CARD}
                >
                  {card}
                </a>
              ) : (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={entryLabel(item)}
                  onClick={() => opens.open(item)}
                  className={CARD}
                >
                  {card}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** How far from the screen the end calls the next page: a few lines of posters, so scrolling seldom meets it. */
const AHEAD = '1600px'

/** Calls `ask` while the element the ref is on is near the screen. `read` changes with each page: an end still near then
 * calls the next one. */
function useNearEnd(ask: (() => void) | undefined, read: number) {
  const [end, setEnd] = useState<Element | null>(null)
  useEffect(() => {
    if (!end || !ask) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) ask()
      },
      { rootMargin: `${AHEAD} 0px` },
    )
    observer.observe(end)
    return () => observer.disconnect()
  }, [end, ask, read])
  return setEnd
}

/** The months, and the foot that brings the next page as she nears it. `opens` keeps its identity between draws. */
export function DiaryMonths({
  diary,
  more,
  heading = 'h2',
  opens,
}: {
  diary: DiaryView
  more?: MorePages
  heading?: 'h2' | 'h3'
  opens: Opens
}) {
  const sizes = usePosterImage()
  const { items } = diary
  const list = useRef<HTMLDivElement>(null)
  // Asked for by hand, a page's first poster takes the focus.
  const focusOn = useRef<number | null>(null)
  useEffect(() => {
    const item = focusOn.current === null ? undefined : items[focusOn.current]
    if (item === undefined) return
    focusOn.current = null
    list.current?.querySelector<HTMLElement>(`#${itemId(item)} > *`)?.focus()
  }, [items])
  const ask = more && diary.more && !more.failed ? more.more : undefined
  const end = useNearEnd(ask, items.length)
  return (
    <div ref={list} className="flex flex-col gap-section">
      {diaryMonths(items).map((month) => (
        <Month
          key={month.key}
          month={month}
          sizes={sizes}
          heading={heading}
          opens={opens}
        />
      ))}
      {more && diary.more && (
        <div ref={end}>
          <LoadMore
            loading={more.loading}
            failed={more.failed}
            words={DIARY.pages}
            onMore={() => {
              focusOn.current = items.length
              more.more()
            }}
          />
        </div>
      )}
    </div>
  )
}

/** The Perfil's Diário, as whoever looks sees it, or `note` when there is nothing to show but something to say (her own
 * switch off); nothing at all when there is neither. */
export function ProfileDiary({
  handle,
  diary,
  more,
  note,
}: {
  handle: string
  diary: DiaryView
  more?: MorePages
  note?: ReactNode
}) {
  const opens = useMemo(
    () => ({ hrefOf: (item: HistoryCard) => watchPagePath(handle, item) }),
    [handle],
  )
  if (diary.items.length === 0 && note === undefined) return null
  return (
    <section
      id="historico"
      aria-labelledby="historico-titulo"
      className="flex scroll-mt-4 flex-col gap-group"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 id="historico-titulo" className="text-title-l text-fg">
          {DIARY.title}
        </h2>
        {diary.items.length > 0 && (
          <span className="text-caption text-fg-2 tabular-nums">
            {seenText(diary.counts)}
          </span>
        )}
      </header>
      {note !== undefined && <p className="text-body-m text-fg-2">{note}</p>}
      {diary.items.length > 0 && (
        <DiaryMonths diary={diary} more={more} heading="h3" opens={opens} />
      )}
    </section>
  )
}
