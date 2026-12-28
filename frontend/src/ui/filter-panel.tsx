import { useCallback, useEffect, useState } from 'react'
import type { Within } from '@filmes/finder/similar-list'
import { clearAll, similarGroups } from '@filmes/finder/filter-facets'
import {
  excludeOf,
  type Filters,
  type Group,
  type Option,
} from '@filmes/finder/discovery'
import { GALLERY_PARAMS } from '@filmes/finder/filter-fields'
import {
  EXPLORE_FILTERS,
  FILTER_HINTS,
  RELEASE_FILTERS,
  excludesAny,
  type FilterLayout,
} from '@filmes/finder/filter-layout'
import type { FindOptions } from '@filmes/finder/filter-page'
import type { ReadTags } from '@filmes/finder/tag-menu'
import { discoveryGroups } from '@filmes/finder/filter-groups'
import {
  back,
  CLOSED_FILTERS,
  openFilters,
} from '@filmes/finder/filter-navigation'
import { readGalleryCount, readTagMenu } from '#/content/gallery'
import {
  LIST_GROUPS,
  galleryListState,
  gallerySearch,
  type GallerySearch,
  type ListState,
} from '#/content/gallery-search'
import type { GalleryView } from '#/platform/people'
import { useBackLevels } from './ds/back-levels'
import { FilterPanel } from './ds/filter-panel'
import type { FilterGroup } from './ds/filter-sheet'
import { FILTER_SHEET } from './ds/filter-state'
import { findOptions, GALLERY, labelIn, nounOf } from './gallery-query'
import type { FilterPanelOpening } from './list-filters'
import { useTapsLearned } from './taps-learned'

// Filtros over a draft (#3176), read when she first opens it: what she taps waits here for Ver N títulos, and the count
// of what it leaves is asked a beat after the last tap. Each level is a history entry Back pops (#2717). Explorar, the
// Casa's and Lançamentos open it with their own filters.

/** The history entries each level holds. */
const LEVELS = { closed: 0, facets: 1, facet: 2 } as const

/** How long the count waits after the last tap. */
const COUNT_DELAY = 300

type Count = (filters: Filters) => Promise<number | null>

/** The count of what the draft leaves; null while it is on its way, or when
 * it cannot be said. A draft equal to the last asks nothing. */
function useCount(draft: Filters, open: boolean, count: Count) {
  const [counted, setCounted] = useState<{ key: string; n: number | null }>()
  const key = JSON.stringify(draft)
  useEffect(() => {
    if (!open) return
    const stale = new AbortController()
    const say = (n: number | null) => {
      if (!stale.signal.aborted) setCounted({ key, n })
    }
    const timer = setTimeout(() => {
      count(JSON.parse(key) as Filters).then(say, () => say(null))
    }, COUNT_DELAY)
    return () => {
      stale.abort()
      clearTimeout(timer)
    }
  }, [key, open, count])
  return counted?.key === key ? counted.n : null
}

type PanelProps = {
  layout?: FilterLayout
  groups: readonly Group[]
  /** What is on as it opens; the draft starts from it. */
  initial: Filters
  start?: string
  /** The names of the draft's values that no filter lists. */
  names?: (filters: Filters) => readonly Option[]
  hints?: Readonly<Record<string, string>>
  /** Must keep its identity: a module's function, or `useCallback`. */
  count: Count
  words: (n: number, filters: Filters) => string
  /** The draft with every filter off. */
  clear?: (filters: Filters) => Filters
  find?: FindOptions
  readTags?: ReadTags
  onLearn?: (group: string, option: Option) => void
  onApply: (next: Filters) => void
}

const findNothing = () => Promise.resolve([])
const noNames = () => []

export function FiltersPanel({
  layout = EXPLORE_FILTERS,
  groups,
  initial,
  start,
  names = noNames,
  hints,
  count,
  words,
  clear = clearAll,
  find = findNothing,
  readTags,
  onLearn,
  onApply,
}: PanelProps) {
  const [opened] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [picked, setPicked] = useState<readonly Option[]>([])
  const [navigation, navigate] = useState(() => openFilters(start))
  const leave = useBackLevels(LEVELS[navigation.level], () =>
    navigate(back(navigation)),
  )
  const n = useCount(draft, navigation.level !== 'closed', count)
  const tapsLearned = useTapsLearned(excludesAny(draft))
  const cleared = clear(draft)
  const some = Object.keys(cleared).length !== Object.keys(draft).length
  return (
    <FilterPanel
      layout={layout}
      groups={groups}
      opened={opened}
      filters={draft}
      // One she takes off keeps its name while it is in view.
      found={[...names(draft), ...names(opened), ...picked]}
      hints={hints}
      navigation={navigation}
      onNavigate={navigate}
      onChange={(next, learned) => {
        if (learned) {
          onLearn?.(learned.group, learned.option)
          setPicked((now) => [...now, learned.option])
        }
        setDraft(next)
      }}
      onClear={some ? () => setDraft(cleared) : undefined}
      find={find}
      readTags={readTags}
      explain={!tapsLearned && groups.some(excludeOf)}
      result={n === null ? null : { words: words(n, draft), empty: n === 0 }}
      onApply={() => {
        navigate(CLOSED_FILTERS)
        // One Back from the new address comes back here.
        leave(() => onApply(draft))
      }}
    />
  )
}

/** A query as the shared filters read it: each field a string. */
const fieldsOf = (search: object): Filters =>
  Object.fromEntries(
    Object.entries(search).map(([key, value]) => [key, String(value)]),
  )

const groupOf = (key: string) =>
  LIST_GROUPS.find((group) => GALLERY_PARAMS[group].include === key)

/** The names the page knows of the draft's values. */
const namesIn =
  (groups: (state: ListState) => readonly FilterGroup[]) =>
  (filters: Filters): Option[] => {
    const state = galleryListState(gallerySearch(filters))
    const label = labelIn(groups(state))
    return Object.entries(state).flatMap(([group, values]) =>
      Object.keys(values).map((value) => ({
        value,
        label: label(group, value),
      })),
    )
  }

/** "Ver 9 títulos", and "até" with a service on, which the count leaves out
 * (#1040). */
const galleryWords = (n: number, filters: Filters) =>
  FILTER_SHEET.apply(n, nounOf(gallerySearch(filters)) ?? FILMS, {
    upTo: 'servico' in filters || 'sem-servico' in filters,
  })
const FILMS = { one: 'filme', many: 'filmes' }

type ExplorePanelProps = FilterPanelOpening & {
  /** The page's list filters, with the names she learned. */
  named: (state: ListState) => readonly FilterGroup[]
  /** Keeps the name of a value a search found. */
  onFound: (group: string, option: Option) => void
}

/** What a visitor has no filter of (#2061). */
const PERSONAL = ['visto', 'lista', 'servico', 'oferta']

/** Explorar's Filtros, and those of Dar notas. */
export function GalleryPanel({
  search,
  options,
  visitor,
  rating,
  within,
  named,
  onFound,
  onApply,
  start,
}: ExplorePanelProps & {
  search: GallerySearch
  options: GalleryView['options']
  visitor: boolean
  /** Whose Notas, in Dar notas. */
  rating?: string
  /** The page the filters narrow (#3817). */
  within?: Within
  onApply: (next: GallerySearch) => void
}) {
  const count = useCallback(
    (draft: Filters) =>
      readGalleryCount({
        data: {
          search: gallerySearch(draft),
          ...(rating && { pessoa: rating }),
          within,
        },
      }),
    [rating, within],
  )
  /** Every tag with a title under the draft, in its group (#3371). */
  const readTags: ReadTags = useCallback(
    (draft, asked) =>
      readTagMenu({
        data: {
          search: gallerySearch(draft),
          ...(rating && { pessoa: rating }),
          within,
          ...asked,
        },
      }),
    [rating, within],
  )
  const find = useCallback(
    (key: string, text: string, draft?: Filters) =>
      findOptions(key, text, draft, rating, within),
    [rating, within],
  )
  return (
    <FiltersPanel
      initial={fieldsOf(search)}
      start={start}
      groups={(within?.kind === 'similar'
        ? similarGroups(discoveryGroups(options, []))
        : discoveryGroups(options, [])
      ).filter(({ key }) => !visitor || !PERSONAL.includes(key))}
      names={namesIn(named)}
      hints={FILTER_HINTS}
      count={count}
      words={galleryWords}
      // Dar notas lists what she has not seen, whatever she clears.
      clear={(draft) => ({
        ...clearAll(draft),
        ...(rating && draft.visto && { visto: draft.visto }),
      })}
      find={find}
      readTags={readTags}
      onLearn={(key, option) => onFound(groupOf(key) ?? key, option)}
      onApply={(next) => onApply(gallerySearch(next))}
    />
  )
}

/** The Casa's Filtros (#2831), over the filters its server sends the phone
 * and the TV too. */
export function CasaPanel({
  filters,
  groups,
  named,
  onFound,
  ...own
}: ExplorePanelProps &
  Pick<PanelProps, 'groups' | 'count' | 'onApply'> & {
    find: NonNullable<PanelProps['find']>
    readTags: ReadTags
    filters: Filters
  }) {
  return (
    <FiltersPanel
      {...own}
      initial={filters}
      groups={groups}
      names={namesIn(named)}
      hints={FILTER_HINTS}
      words={galleryWords}
      onLearn={(key, option) => onFound(groupOf(key) ?? key, option)}
    />
  )
}

/** Lançamentos' own filters (#2970), in the same pattern. */
export function ReleasesPanel<T extends object>({
  search,
  read,
  count,
  onApply,
  ...own
}: Pick<PanelProps, 'groups' | 'start'> & {
  search: T
  /** The query those fields say. */
  read: (filters: Filters) => T
  count: (search: T) => Promise<number | null>
  onApply: (next: T) => void
}) {
  const counted = useCallback(
    (draft: Filters) => count(read(draft)),
    [count, read],
  )
  return (
    <FiltersPanel
      {...own}
      layout={RELEASE_FILTERS}
      initial={fieldsOf(search)}
      hints={{ onde: GALLERY.justWatch }}
      count={counted}
      words={(n, draft) =>
        FILTER_SHEET.apply(n, nounOf(gallerySearch(draft)) ?? FILMS)
      }
      onApply={(next) => onApply(read(next))}
    />
  )
}
