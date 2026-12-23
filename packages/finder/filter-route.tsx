// The filters' two screens (#2770).
import { useEffect, useState } from 'react'
import { PinPrompt } from './access'
import { device, client } from './app-device'
import { type ShelfScreen } from './app-screens'
import { shelfPlay } from './app-viewing'
import { type Profile } from './client'
import { type Filters, type Discovery } from './discovery'
import { FilterScreen, type FilterScreenProps } from './filter-screens'
import { SORT_FACET } from './filter-facets'
import { ownOrder } from './explore-chips'
import { kindSlot } from './kind-choices'
import { titleFilters, type Search } from './title-search'
import { type App } from './use-app'

/** A search whose filters she is editing. */
type EditedSearch = Search & { filters: Filters; results: Discovery }
export const editsFilters = (search?: Search): search is EditedSearch =>
  !!(search?.editing && search.filters && search.results)

/** Filtros or one of its facets, each on a route of its own. */
export function filterPage(
  app: App,
  screen: ShelfScreen,
  search: EditedSearch,
) {
  const { back, discoverFilms, posters, setScreen } = app
  const { profiles } = screen
  const { primary } = shelfPlay(app, screen)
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
      person={primary.person}
      page={search.results}
      applied={search.facet === SORT_FACET ? applied : shown}
      order={ownOrder(destaque)}
      groups={search.results.groups}
      draft={draft}
      facet={search.facet}
      context={{
        memory: search.memory,
        otherFilters:
          kindSlot(draft.filters) === kindSlot(applied)
            ? search.otherFilters
            : applied,
      }}
      change={(filters, found) =>
        withDraft({
          draft: { ...draft, filters, found: found ?? draft.found },
        })
      }
      quick={search.results.chrome?.quick}
      open={(facet, last) => withDraft({ facet, draft: { ...draft, last } })}
      back={back}
      posters={{
        room: posters.room,
        size: posters.size,
        choose: posters.choose,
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
}

/** How many titles the filters' draft leaves, counted a moment after she
 * stops choosing; a streaming service, counted by none, says "até". */
function useFilterTotal(
  person: string,
  filters: Filters,
  applied: Filters,
  page: Discovery,
) {
  const key = JSON.stringify(filters)
  const same = key === JSON.stringify(applied)
  const limited = !!(filters.servico || filters['sem-servico'])
  const [preview, setPreview] = useState<{
    key: string
    total: number | null
  }>()
  useEffect(() => {
    if (same || limited) return
    const run = { active: true }
    const timer = setTimeout(() => {
      void client.explore(person, JSON.parse(key) as Filters).then(
        (result) => {
          if (run.active) setPreview({ key, total: result.total })
        },
        () => {
          /* A failed count must still allow applying the filters. */
        },
      )
    }, 300)
    return () => {
      run.active = false
      clearTimeout(timer)
    }
  }, [person, key, same, limited])
  const total = same ? page.total : preview?.key === key ? preview.total : null
  return { total, upTo: limited && total !== null }
}

/** One of the filters' two screens (#2770), with the count of what they
 * leave and the PIN of a locked profile a group adds. */
function FilterRoute({
  profiles,
  person,
  page,
  applied,
  draft,
  ...props
}: Omit<FilterScreenProps, 'total' | 'upTo' | 'television' | 'find'> & {
  profiles: Profile[]
  person: string
  page: Discovery
  applied: Filters
}) {
  const [pending, setPending] = useState<{
    profile: Profile
    next: Filters
  }>()
  const { total, upTo } = useFilterTotal(person, draft.filters, applied, page)
  if (pending)
    return (
      <PinPrompt
        profile={pending.profile}
        television={device.television}
        unlock={client.unlock}
        cancel={() => setPending(undefined)}
        done={() => {
          props.change(pending.next)
          setPending(undefined)
        }}
      />
    )
  return (
    <FilterScreen
      {...props}
      draft={draft}
      television={device.television}
      total={total}
      upTo={upTo}
      find={(field, query) => client.options(person, field, query)}
      change={(next, found) => {
        const current = draft.filters.grupo?.split(',')
        const added = next.grupo
          ?.split(',')
          .find((id) => !current?.includes(id))
        const profile = profiles.find((p) => p.person === added)
        if (profile?.locked) setPending({ profile, next })
        else props.change(next, found)
      }}
    />
  )
}
