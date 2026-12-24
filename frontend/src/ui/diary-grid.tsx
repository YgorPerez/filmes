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
import { LATEST, latestDay, PROFILE_WORDS } from '@filmes/finder/profile-words'
import type { SeenCounts } from '@filmes/finder/seen-words'
import type { HistorySeries } from '@filmes/finder/social-views'
import { watchPagePath } from '#/content/person-action'
import { anyKind, NONE_OF_KINDS } from '@filmes/finder/kind-choices'
import type { HistoryCard, HistoryScreenPage } from '#/platform/lists'
import { KindRow, kindsHref, type KindCut } from './kind-row'
import { AppLink } from './ds/button'
import { Icon } from './ds/icons'
import { SeenSeal } from './ds/finder-card'
import { Poster } from './ds/poster'
import { LoadMore } from './ds/virtual-grid'
import type { MorePages } from './feed'
import { usePosterImage } from './poster-grid'
import { HEAD_ACTION, LATEST_GRID } from './profile-top'

// The Diário's posters (#2983, map #2937 D31): what a Pessoa saw, by month, each entry its poster with her Nota in the
// corner, as in Explorar, and the day under it (#3180), and the ones without a day in a group after the months. The grid is Explorar's, in the size she chose
// there. `/diario` opens each entry in a sheet (`diary.tsx`); the Perfil leads to the entry's page, where its Curtidas
// are. An entry far from the screen keeps its place and is not drawn (`content-visibility`), so a Diário of thousands
// scrolls as one of ten, and stays one list to the keyboard and to a search in the page.

/** The pages read so far, as one. */
export type DiaryView = {
  series?: readonly HistorySeries[]
  items: readonly HistoryCard[]
  counts: SeenCounts
  /** The kinds worth offering over it (#3189). */
  kinds: HistoryScreenPage['kinds']
  /** Whether a page comes after the last one read. */
  more: boolean
}

/** The pages of a Diário read so far, as one; null with none. */
export function diaryOf(
  pages: ReadonlyArray<HistoryScreenPage | null> = [],
): DiaryView | null {
  const read = pages.filter((page) => page !== null)
  const [first] = read
  return first === undefined
    ? null
    : {
        items: read.flatMap((page) => page.items),
        series: first.series,
        counts: first.counts,
        kinds: first.kinds,
        more: read.at(-1)?.next != null,
      }
}

/** The kinds over a Diário's posters (#3189), and what they left when it is
 * nothing. */
export function DiaryKinds({
  diary,
  kinds,
  path,
  go,
}: KindCut & { diary: DiaryView; path: string }) {
  return (
    <>
      <KindRow
        kinds={kinds}
        held={diary.kinds}
        hrefOf={(next) => kindsHref(path, next)}
        go={go}
      />
      {diary.items.length === 0 && anyKind(kinds) && (
        <p className="text-body-m text-fg-2">{NONE_OF_KINDS}</p>
      )}
    </>
  )
}

/** What a poster opens: the entry's sheet, or its page. */
type Opens =
  | { open: (item: HistoryCard) => void; hrefOf?: never }
  | { hrefOf: (item: HistoryCard) => string; open?: never }

/** The room around a card for its focus ring, which the box of an undrawn entry would cut. */
const ITEM =
  '-m-1 min-w-0 scroll-mt-4 p-1 [contain-intrinsic-height:auto_12.5rem] [content-visibility:auto]'

const CARD =
  'group block w-full cursor-pointer rounded-md text-left font-ui text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const itemId = (item: HistoryCard) => `vez-${item.id.replace(/[^\w-]/g, '-')}`

function Card({
  item,
  sizes,
  day = dayMark,
}: {
  item: HistoryCard
  sizes: string
  /** How the day is said: "sáb 12" under its month's title. */
  day?: (day: string) => string
}) {
  const said = item.day === null ? null : day(item.day)
  return (
    <div className="@container title-card flex min-w-0 flex-col gap-1.5">
      <div aria-hidden="true" className="relative">
        <Poster
          src={item.poster}
          title={item.title}
          sizes={sizes}
          className="transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]"
        />
        {(item.visibility === 'private' || item.hidden) && (
          <span className="absolute top-1.5 left-1.5 rounded-xs bg-canvas p-1 text-fg">
            <Icon name="lock" size={14} />
          </span>
        )}
        {item.rating !== null && (
          <span className="absolute bottom-1.5 left-1.5 flex">
            <SeenSeal mark={item.rating} />
          </span>
        )}
      </div>
      {said !== null && (
        <span
          aria-hidden="true"
          className="text-caption whitespace-nowrap text-fg-2 tabular-nums"
          // A large font stops where the poster does: a character is some 0.55 of the size.
          style={{
            fontSize: `min(var(--text-caption), ${Math.floor(175 / said.length)}cqi)`,
          }}
        >
          {said}
        </span>
      )}
    </div>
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
  opens,
}: {
  month: DiaryMonth<HistoryCard>
  sizes: string
  opens: Opens
}) {
  const id = `mes-${month.key || 'sem-data'}`
  return (
    <section aria-labelledby={id} className="flex flex-col gap-group">
      <h2 id={id} className="text-title-m text-fg">
        {month.title}
      </h2>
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

/** Calls `ask` when the element the ref is on is near the screen. */
function useNearEnd(ask: (() => void) | undefined) {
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
  }, [end, ask])
  return setEnd
}

/** The months, and the foot that brings the next page as she nears it. `opens` keeps its identity between draws. */
export function DiaryMonths({
  diary,
  more,
  opens,
}: {
  diary: DiaryView
  more?: MorePages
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
  const end = useNearEnd(ask)
  return (
    <div ref={list} className="flex flex-col gap-section">
      {diaryMonths(items).map((month) => (
        <Month key={month.key} month={month} sizes={sizes} opens={opens} />
      ))}
      {more && diary.more && (
        // Another end after each page: one still near then calls the next.
        <div key={items.length} ref={end}>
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

/** The latest of a Perfil's Diário (#2984), as whoever looks sees it, each poster with its Nota and day and leading to the
 * entry's page, and "Ver tudo" (`all`) to the whole; or `note` when there is nothing to show but something to say (her own
 * switch off); nothing at all when there is neither. */
export function LatestEntries({
  handle,
  items,
  today,
  all,
  note,
}: {
  handle: string
  items: readonly HistoryCard[]
  today: string | null
  all: string
  note?: ReactNode
}) {
  const words = PROFILE_WORDS.diary
  if (items.length === 0 && note === undefined) return null
  return (
    <section
      id="historico"
      aria-labelledby="historico-titulo"
      className="flex scroll-mt-4 flex-col gap-group"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="historico-titulo" className="text-title-m text-fg">
          {words.title}
        </h2>
        {items.length > 0 && (
          <AppLink
            href={all}
            aria-label={words.allLabel}
            className={HEAD_ACTION}
          >
            {words.all}
          </AppLink>
        )}
      </div>
      {note !== undefined && <p className="text-body-m text-fg-2">{note}</p>}
      {items.length > 0 && (
        <ul className={LATEST_GRID}>
          {items.slice(0, LATEST).map((item) => (
            <li key={item.id} className="min-w-0">
              <a
                href={watchPagePath(handle, item)}
                aria-label={entryLabel(item)}
                className={CARD}
              >
                <Card
                  item={item}
                  sizes="(min-width: 560px) 145px, 33vw"
                  day={(day) => latestDay(day, today)}
                />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** A Perfil's whole Diário (#2984), by month, each poster leading to the entry's page. */
export function ProfileDiaryMonths({
  handle,
  diary,
  more,
}: {
  handle: string
  diary: DiaryView
  more?: MorePages
}) {
  const opens = useMemo(
    () => ({ hrefOf: (item: HistoryCard) => watchPagePath(handle, item) }),
    [handle],
  )
  return <DiaryMonths diary={diary} more={more} opens={opens} />
}
