// Filtros on its routes (#2770, #3177): what the app knows of its draft, the
// count of what it leaves, and the PIN of a locked profile a group adds.
import { memo, useCallback, useEffect, useState } from 'react'
import { PinPrompt } from './access'
import { client, device, network } from './app-device'
import { type ShelfScreen } from './app-screens'
import { type Profile } from './client'
import {
  type Discovery,
  type Filters,
  type Group,
  type Option,
  excludeOf,
} from './discovery'
import { ownOrder } from './explore-chips'
import { SORT_FACET } from './filter-facets'
import { chipSpot } from './filter-first'
import { TAPS_LEARNED, excludesAny, withoutServices } from './filter-layout'
import { FilterScreen, type FilterScreenProps } from './filter-screens'
import type { ReadTags } from './tag-menu'
import { titleFilters, type Search } from './title-search'
import { type Pages } from './use-app'
import { posterGrid } from './viewport'

/** What Filtros reads of its titles: Explorar's, or those of the page of a
 * studio, a country or a language (#3818). */
type FilterReads = Pick<typeof client, 'explore' | 'options' | 'tags'>

/** A search whose filters she is editing. */
type EditedSearch = Search & { filters: Filters; results: Discovery }
export const editsFilters = (search?: Search): search is EditedSearch =>
  !!(search?.editing && search.filters && search.results)

/** Filtros or one of its pages, each on a route of its own. */
export const FilterPage = memo(function FilterPage({
  back,
  choosePosters,
  discoverFilms,
  posterSize,
  screen,
  search,
  setScreen,
  width,
}: Pages['filters'] & { screen: ShelfScreen; search: EditedSearch }) {
  const { profiles, viewers } = screen
  // Over a Destaque of its own (#2970) she starts with no filter, and what
  // she picks leads to the Galeria. Its Ordenar only shows its order, so
  // there the count stays the Destaque's.
  const shown = titleFilters(search.filters, search.query)
  const { destaque, ...applied } = shown
  const draft = search.draft ?? { filters: applied, found: [] }
  const withDraft = (next: Partial<typeof search>) =>
    setScreen({ ...screen, search: { ...search, draft, ...next } })
  return (
    <FilterRoute
      profiles={profiles}
      person={viewers[0].person}
      page={search.results}
      applied={search.facet === SORT_FACET ? applied : shown}
      opened={applied}
      order={ownOrder(destaque)}
      groups={search.results.groups}
      draft={draft}
      facet={search.facet}
      change={(filters, found, last) =>
        withDraft({
          draft: {
            ...draft,
            filters,
            found: found ?? draft.found,
            ...(last !== undefined && { last }),
          },
        })
      }
      open={(facet, last) => withDraft({ facet, draft: { ...draft, last } })}
      back={back}
      posters={{
        room: posterGrid(width, device.television, posterSize).room,
        size: posterSize,
        choose: choosePosters,
      }}
      // Only the size of the posters changed: back to them, where she was.
      apply={() =>
        search.straight &&
        JSON.stringify(draft.filters) === JSON.stringify(applied)
          ? back()
          : discoverFilms(screen, draft.filters, false, true, {
              // The row then shows the chip she came from.
              highlight: search.straight ? search.facet : undefined,
            })
      }
    />
  )
})

/** How many titles the draft leaves, counted a moment after she stops
 * choosing: undefined until then, null when it cannot be said. A streaming
 * service is asked title by title, so the count goes without it and is the
 * most it can be. */
function useFilterTotal(
  reads: FilterReads,
  person: string,
  filters: Filters,
  applied: Filters,
  page: Discovery,
) {
  const same = JSON.stringify(filters) === JSON.stringify(applied)
  const counted = withoutServices(filters)
  const upTo = Object.keys(counted).length !== Object.keys(filters).length
  const key = JSON.stringify(counted)
  const known = same && page.total !== null
  const [preview, setPreview] = useState<{
    key: string
    total: number | null
  }>()
  useEffect(() => {
    if (known) return
    const run = { active: true }
    const say = (total: number | null) => {
      if (run.active) setPreview({ key, total })
    }
    const timer = setTimeout(() => {
      void reads.explore(person, JSON.parse(key) as Filters).then(
        (result) => say(result.total),
        // A failed count must still allow applying the filters.
        () => say(null),
      )
    }, 300)
    return () => {
      run.active = false
      clearTimeout(timer)
    }
  }, [reads, person, key, known])
  const total = known
    ? page.total
    : preview?.key === key
      ? preview.total
      : undefined
  return { total, upTo }
}

/** Whether the foot says how the taps go: until she excludes something on
 * this device. */
function useTapsUnknown(filters: Filters) {
  const [learned, setLearned] = useState<boolean>()
  const now = excludesAny(filters)
  if (now && !learned) setLearned(true)
  useEffect(() => {
    void network('catalogo-local', { key: TAPS_LEARNED }).then(
      (kept: { learned?: unknown } | null) =>
        setLearned((was) => was || kept?.learned === true),
      () => setLearned((was) => was ?? false),
    )
  }, [])
  useEffect(() => {
    if (!now) return
    void network('catalogo-local', {
      key: TAPS_LEARNED,
      memory: { learned: true },
    }).catch(() => undefined)
  }, [now])
  return learned === false
}

/** The names of the values Filtros opened with that no filter lists
 * (people, sagas), asked by their id. A tag is its own name. */
function useNames(
  reads: FilterReads,
  person: string,
  groups: readonly Group[],
  opened: Filters,
) {
  const [names, setNames] = useState<readonly Option[]>([])
  const unknown = groups
    .filter((group) => group.lookup && group.key !== 'tag')
    .flatMap((group) =>
      [opened[group.key], opened[excludeOf(group) ?? '']]
        .flatMap((values) => values?.split(',') ?? [])
        .map((value) => group.key + ':' + value),
    )
    .join()
  useEffect(() => {
    if (!unknown) return
    const run = { active: true }
    const asked = unknown.split(',').map(async (each) => {
      const [field, value] = each.split(':')
      const options = await reads.options(person, field, value)
      return options.filter((option) => option.value === value)
    })
    void Promise.allSettled(asked).then((answers) => {
      if (run.active)
        setNames(
          answers.flatMap((got) =>
            got.status === 'fulfilled' ? got.value : [],
          ),
        )
    })
    return () => {
      run.active = false
    }
  }, [reads, person, unknown])
  return names
}

type Change = (
  filters: Filters,
  found?: readonly Option[],
  /** Where the TV's focus comes back to. */
  last?: string,
) => void

/** One of Filtros' screens, or the PIN of a locked profile she adds. */
export function FilterRoute({
  reads = client,
  profiles,
  person,
  page,
  applied,
  draft,
  change,
  ...props
}: Omit<
  FilterScreenProps,
  'total' | 'upTo' | 'television' | 'find' | 'readTags' | 'explain' | 'change'
> & {
  reads?: FilterReads
  profiles: Profile[]
  person: string
  page: Discovery
  applied: Filters
  change: Change
}) {
  const [pending, setPending] = useState<{
    profile: Profile
    next: Filters
  }>()
  const count = useFilterTotal(reads, person, draft.filters, applied, page)
  const explain = useTapsUnknown(draft.filters)
  const names = useNames(reads, person, props.groups, props.opened)
  const find = useCallback(
    (field: string, query: string, filters?: Filters) =>
      reads.options(person, field, query, filters),
    [reads, person],
  )
  const readTags = useCallback<ReadTags>(
    (filters, asked) => reads.tags(person, filters, asked),
    [reads, person],
  )
  if (pending) {
    const { profile, next } = pending
    const leave = (filters: Filters) => {
      change(filters, undefined, chipSpot('grupo', profile.person))
      setPending(undefined)
    }
    return (
      <PinPrompt
        profile={profile}
        television={device.television}
        unlock={client.unlock}
        backToPicker
        cancel={() => leave(draft.filters)}
        done={() => leave(next)}
      />
    )
  }
  return (
    <FilterScreen
      {...props}
      {...count}
      draft={{ ...draft, found: [...draft.found, ...names] }}
      television={device.television}
      explain={explain}
      find={find}
      readTags={readTags}
      change={(next, found) => {
        const profile = lockedIn(profiles, draft.filters, next)
        if (profile) setPending({ profile, next })
        else change(next, found)
      }}
    />
  )
}

/** The locked profile a group would add. */
function lockedIn(profiles: Profile[], now: Filters, next: Filters) {
  const current = now.grupo?.split(',')
  const added = next.grupo?.split(',').find((id) => !current?.includes(id))
  return profiles.find((p) => p.person === added && p.locked)
}
