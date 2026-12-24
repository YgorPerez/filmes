import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  entryRow,
  progressRing,
  STATS_LISTS,
  type StatsOrder,
} from '@filmes/finder/stats-lists'
import { STATS_PAGE, type StatsScope } from '@filmes/finder/stats-page'
import { galleryHref, type GallerySearch } from '#/content/gallery-search'
import { AppLink, Button } from './ds/button'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import SheetDialog from './ds/sheet-dialog'
import { LoadMore, useNearEnd } from './ds/virtual-grid'
import { usePosterImage } from './poster-grid'
import { EntryRow, RingRow, topOf } from './stats-rows'
import {
  TitlePoster,
  useEntries,
  useTitles,
  type StatsSource,
} from './stats-titles'

// "Ver todos" of the Estatísticas (#3193, #3194): the whole list behind a value, as posters with the day under each,
// and the whole of a list of people, genres or progress, where a tap opens the posters of one. It loads the first time
// one opens (`AllTitles` and `AllEntries`, in `stats-behind.tsx`).

export type AllTitlesProps = {
  source: StatsSource
  of: string
  caption: string
  open: boolean
  onClose: () => void
}

export function AllTitlesSheet({ open, onClose, ...list }: AllTitlesProps) {
  return (
    <SheetDialog open={open} onClose={onClose} title={list.caption} size="tall">
      {open && <AllList {...list} />}
    </SheetDialog>
  )
}

/** The rest of a list, as its end comes near. */
function More({
  query,
  count,
  words,
}: {
  query: ReturnType<typeof useTitles | typeof useEntries>['query']
  /** How many are drawn. */
  count: number
  words: typeof STATS_PAGE.pages | typeof STATS_LISTS.pages
}) {
  const { hasNextPage, isError, fetchNextPage, refetch, data } = query
  const next = useCallback(
    () => void (data === undefined ? refetch() : fetchNextPage()),
    [data, fetchNextPage, refetch],
  )
  const end = useNearEnd(hasNextPage && !isError ? next : undefined)
  if (!hasNextPage && !isError && !query.isPending) return null
  return (
    // Another end after each page: one still near then calls the next.
    <div key={count} ref={end}>
      <LoadMore
        loading={query.isFetchingNextPage || query.isPending}
        failed={isError}
        words={words}
        onMore={next}
      />
    </div>
  )
}

function AllList({
  source,
  of,
  caption,
}: Pick<AllTitlesProps, 'source' | 'of' | 'caption'>) {
  const { query, titles } = useTitles(source, of)
  const sizes = usePosterImage()
  const gallery = galleryOf(of, source.scope)
  return (
    <div className="flex flex-col gap-4 pb-4">
      {gallery !== null && (
        <AppLink
          className="-my-2 inline-flex min-h-11 items-center gap-1 self-start text-control-s text-brand-ink underline-offset-4 hover:underline"
          href={galleryHref(gallery)}
        >
          {STATS_LISTS.gallery}
          <Icon name="chevronRight" size={18} className="shrink-0" />
        </AppLink>
      )}
      <ul
        aria-label={caption}
        className="grid grid-cols-3 gap-3 min-[560px]:grid-cols-4"
      >
        {titles.map((title) => (
          <li key={title.id} className="min-w-0">
            <TitlePoster of={of} title={title} sizes={sizes} day />
          </li>
        ))}
      </ul>
      <More query={query} count={titles.length} words={STATS_PAGE.pages} />
    </div>
  )
}

const FIELDS: Readonly<Record<string, keyof GallerySearch>> = {
  genres: 'genero',
  countries: 'pais',
  languages: 'idioma',
  themes: 'tag',
  moods: 'clima',
  composers: 'compositor',
  studios: 'estudio',
  lists: 'curadoria',
  awards: 'premio',
  series: 'saga',
  filmLists: 'lista_id',
}

const PEOPLE = new Set([
  'directors',
  'creators',
  'cast',
  'writers',
  'cinematographers',
  'producers',
])

/** The same list in Explorar; null where Explorar has none. It knows what
 * the one looking has seen, so only her own page asks for what is left. */
const galleryOf = (
  of: string,
  { own, kind }: StatsScope,
): GallerySearch | null => {
  if (of.startsWith('decade:')) return { decada: Number(of.slice(7)) }
  const [list = '', id = '', side] = of.split('/')
  const unseen = own && side === 'left' ? { visto: 'nao' as const } : {}
  if (of.startsWith('filmLists/watchlist'))
    return own ? { lista: 'sim', ...unseen } : null
  if (of.startsWith('lists/top-rated')) return { maior_nota: 'sim', ...unseen }
  const field = FIELDS[list] ?? (PEOPLE.has(list) ? 'com' : undefined)
  if (field === undefined) return null
  const shows = kind === 'shows' || list === 'creators'
  return { ...(shows && { tipo: 'serie' }), [field]: id, ...unseen }
}

export type AllEntriesProps = {
  source: StatsSource
  /** A list of the engine's `statsEntries`. */
  of: string
  order: StatsOrder
  title: string
  open: boolean
  onClose: () => void
}

type Opened = { key: string; caption: string; body: ReactNode }

export function AllEntriesSheet({
  open,
  onClose,
  title,
  ...list
}: AllEntriesProps) {
  const [opened, setOpened] = useState<Opened | null>(null)
  return (
    <SheetDialog
      open={open}
      onClose={() => {
        setOpened(null)
        onClose()
      }}
      title={opened?.caption ?? title}
      size="tall"
    >
      {open && (
        <>
          {opened && (
            <OneEntry key={opened.key} onBack={() => setOpened(null)}>
              {opened.body}
            </OneEntry>
          )}
          <div hidden={opened !== null}>
            <Entries
              {...list}
              title={title}
              back={opened === null}
              onOpen={setOpened}
            />
          </div>
        </>
      )}
    </SheetDialog>
  )
}

/** The posters of one entry, over the list it came from. */
function OneEntry({
  onBack,
  children,
}: {
  onBack: () => void
  children: ReactNode
}) {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus(), [])
  return (
    <div className="flex flex-col gap-3">
      <Button
        ref={back}
        variant="quiet"
        onClick={onBack}
        className="-ml-2 self-start"
      >
        <Icon name="chevronRight" size={18} className="rotate-180" />
        {STATS_LISTS.back}
      </Button>
      {children}
    </div>
  )
}

/** The whole list; the tap that opened one has the focus on the way back,
 * so she is where she was. */
function Entries({
  source,
  of,
  order,
  title,
  back,
  onOpen,
}: Omit<AllEntriesProps, 'open' | 'onClose'> & {
  back: boolean
  onOpen: (opened: Opened) => void
}) {
  const { query, entries } = useEntries(source, of, order)
  const { scope } = source
  const left = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (back) left.current?.focus()
  }, [back])
  const top = topOf(entries, order)
  return (
    <div className="flex flex-col gap-4 pb-4">
      <ul aria-label={title} className="flex flex-col">
        {entries.map((entry) => {
          const isRing = entry.progress !== null
          const { caption } = isRing
            ? progressRing(entry, scope)
            : entryRow(entry, scope)
          const open = (button: HTMLButtonElement) => {
            left.current = button
            onOpen({
              key: entry.key,
              caption,
              body: isRing ? (
                <Sides source={source} entry={entry} />
              ) : (
                <AllList source={source} of={entry.key} caption={caption} />
              ),
            })
          }
          return (
            <li key={entry.key} className="border-b border-line">
              {isRing ? (
                <RingRow ring={progressRing(entry, scope)} onOpen={open} />
              ) : (
                <EntryRow
                  of={of}
                  entry={entry}
                  scope={scope}
                  order={order}
                  top={top}
                  onOpen={open}
                />
              )}
            </li>
          )
        })}
      </ul>
      <More query={query} count={entries.length} words={STATS_LISTS.pages} />
    </div>
  )
}

/** What is left of a list and what she saw of it, one at a time. */
function Sides({
  source,
  entry,
}: {
  source: StatsSource
  entry: Parameters<typeof progressRing>[0]
}) {
  const { sides } = progressRing(entry, source.scope)
  const [chosen, choose] = useState(sides[0]?.side ?? 'left')
  const side = sides.find((one) => one.side === chosen)
  return (
    <>
      {sides.length > 1 && (
        <Segmented
          label={STATS_LISTS.sides}
          options={sides.map((one) => ({ value: one.side, label: one.label }))}
          value={chosen}
          onChange={choose}
        />
      )}
      {side && (
        <AllList
          key={side.key}
          source={source}
          of={side.key}
          caption={side.caption}
        />
      )}
    </>
  )
}
