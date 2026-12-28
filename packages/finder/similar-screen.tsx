// The filters over the Parecidos of a title in the phone app (#3841): Explorar's Filtros on its own routes, over the
// title's page, and the list they narrow.
import { useState } from 'react'
import { device } from './app-device'
import type { ShelfScreen, SimilarSearch } from './app-screens'
import type { Discovery, Filters } from './discovery'
import { editsFilters, FilterRoute } from './filter-route'
import type { SimilarFiltering, SimilarList } from './similar-all'
import { similarOn } from './similar-list'
import type { Pages } from './use-app'
import { facetReads, useFacetTitles } from './use-facet-titles'
import { posterGrid } from './viewport'

const NONE: Filters = {}

/** The list of the Parecidos of the title `film`, on the page `screen`: the
 * phone reads it once she opens the tab, for its filters, and the TV once she
 * nears the end of the first ones. */
export function useSimilarList({
  screen,
  film,
  setScreen,
}: {
  screen: ShelfScreen
  film: string
  setScreen: (screen: ShelfScreen) => void
}): SimilarList {
  const [asked, ask] = useState(false)
  const filtering = similarFiltering(screen, film, setScreen)
  const read = useFacetTitles(
    { kind: 'similar', id: film },
    screen.chooser.person,
    filtering?.filters ?? NONE,
    { asked, before: similarOn(screen)?.results },
  )
  const start = asked ? undefined : () => ask(true)
  return { read, start, opened: filtering && start, filtering }
}

/** What the filters of the title `screen` shows are, and where each of their
 * steps leads; none on the TV. */
function similarFiltering(
  screen: ShelfScreen,
  film: string,
  setScreen: (screen: ShelfScreen) => void,
): SimilarFiltering | undefined {
  if (device.television) return undefined
  const on = similarOn(screen)
  const filters = on?.filters ?? NONE
  const show = (search: Partial<SimilarSearch>) =>
    setScreen({
      ...screen,
      similar: { film, query: '', filters, results: on?.results, ...search },
    })
  return {
    filters,
    picked: on?.highlight,
    apply: (filters: Filters, highlight?: string) =>
      show({ filters, highlight }),
    edit: (results: Discovery, facet?: string) =>
      show({
        results,
        editing: true,
        facet,
        straight: facet !== undefined || undefined,
      }),
  }
}

/** Explorar's Filtros, over the Parecidos of the title alone. */
export function SimilarFilters({
  back,
  choosePosters,
  posterSize,
  screen,
  search,
  setScreen,
  width,
}: Pages['filters'] & { screen: ShelfScreen; search: SimilarSearch }) {
  if (!editsFilters(search)) return null
  const { film, filters, results, straight } = search
  const draft = search.draft ?? { filters, found: [] }
  const withDraft = (next: Partial<SimilarSearch>) =>
    setScreen({ ...screen, similar: { ...search, draft, ...next } })
  return (
    <FilterRoute
      reads={facetReads({ kind: 'similar', id: film }).kept}
      profiles={screen.profiles}
      person={screen.chooser.person}
      page={results}
      applied={filters}
      opened={filters}
      groups={results.groups}
      draft={draft}
      facet={search.facet}
      change={(filters, found, last) =>
        withDraft({
          draft: {
            filters,
            found: found ?? draft.found,
            last: last ?? draft.last,
          },
        })
      }
      open={(facet, last) => withDraft({ facet, draft: { ...draft, last } })}
      back={back}
      posters={{
        room: posterGrid(width, false, posterSize).room,
        size: posterSize,
        choose: choosePosters,
      }}
      apply={() =>
        setScreen({
          ...screen,
          similar: {
            film,
            query: '',
            filters: draft.filters,
            // Its chips stay while the new titles come.
            results,
            // The row then shows the chip she came from.
            highlight: straight ? search.facet : undefined,
          },
        })
      }
    />
  )
}
