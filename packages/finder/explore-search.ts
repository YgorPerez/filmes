// How a search and the Galeria open, for whom, and what they keep.
import { device, network, client } from './app-device'
import { screenOpening } from './app-openings'
import { type ProfilesHome, type ShelfScreen, type Screen } from './app-screens'
import { type lastShelfMemory } from './app-shelves'
import { catalogPage } from './catalog-memory'
import { discoveryViewers, type Profile } from './client'
import { type Discovery, type Filters } from './discovery'
import { predictionOrder } from './loading'
import { viewerFilters } from './filter-fields'
import { groupShelf, returnToShelf } from './home'
import { screenPath } from './routes'
import { galleryVisit, localGalleryEdit, type Search } from './title-search'
import { reportFailure } from './failure-report'
import { tvSuggestions, tvTitleSearch, searchRequest } from './tv-title-search'
import { type useScreen } from './use-screen'

function newer(shown: Discovery, next: Discovery) {
  const { results, offered } = predictionOrder(shown, next)
  return { results, offered, films: results.films }
}

/** The searches of Buscar and Explorar, over the shelf screen she is on. */
export function exploreSearch({
  household,
  lastShelf,
  interrupt,
  setScreen,
  setSelected,
  setSnapshot,
  openViewers,
}: Pick<ReturnType<typeof useScreen>, 'interrupt' | 'setScreen'> & {
  household: string
  lastShelf: ReturnType<typeof lastShelfMemory>
  setSelected: (id: undefined) => void
  setSnapshot: (snapshot: undefined) => void
  openViewers: (
    home: ProfilesHome,
    viewers: Profile[],
    chooser: Profile,
  ) => Promise<ShelfScreen>
}) {
  const beginSearch = (
    screen: Extract<Screen, { kind: 'shelf' }>,
    input: Search,
  ) => {
    setSnapshot(undefined)
    const { pending, finish: complete } = searchRequest(screen, input)
    setScreen(pending)
    const finish = (result: Search) =>
      setScreen((current) => complete(current, result))
    const opened = screenOpening(screenPath(pending, device.television))
    return (read: Promise<Search>) => {
      void read
        .then(finish, () => finish({ ...input, status: 'failed' }))
        .finally(() => opened())
    }
  }
  function liveSearch(
    screen: ShelfScreen,
    query: string,
    suggestion?: Filters,
  ) {
    setSelected(undefined)
    const live =
      screen.search?.live ??
      tvTitleSearch(screen.viewers[0].person, client, screen.viewers.slice(1))
    const input = {
      query,
      live,
      suggestion,
      // Keep this read with its own edit, independent of the poster request.
      suggestions: suggestion
        ? undefined
        : tvSuggestions(client, screen.viewers, query).catch(
            (error: unknown) => {
              reportFailure({ operation: 'page', error })
              return []
            },
          ),
      back: screen.search?.filters
        ? { ...screen.search, back: undefined }
        : screen.search?.back,
    }
    const local = suggestion ? undefined : live.local(query)
    if (local) {
      setSnapshot(undefined)
      setScreen({ ...screen, search: { ...input, films: local } })
      return
    }
    const finish = beginSearch(screen, input)
    finish(live(query, suggestion).then((films) => ({ ...input, films })))
  }
  function openSearch(screen: ShelfScreen) {
    if (device.television) {
      const viewers = screen.search?.filters
        ? discoveryViewers(
            screen.viewers[0],
            screen.profiles,
            screen.search.filters,
          )
        : screen.viewers
      return liveSearch({ ...screen, viewers }, screen.search?.query ?? '')
    }
    setSelected(undefined)
    if (!screen.search?.filters)
      return discoverFilms(screen, viewerFilters(screen.viewers), true)
    setScreen({ ...screen, search: { ...screen.search, focusSearch: true } })
  }
  function changeGroup(screen: ShelfScreen, viewers: Profile[]): ShelfScreen {
    if (
      viewers.length === screen.viewers.length &&
      viewers.every((p, i) => p.person === screen.viewers[i].person) &&
      screen.chooser.person === viewers[0].person
    )
      return screen
    interrupt()
    const home: ProfilesHome = {
      kind: 'profiles',
      household,
      profiles: screen.profiles,
      ...(screen.playback === false && { playback: screen.playback }),
    }
    const updated = {
      ...screen,
      fromSession: undefined,
      from: undefined,
      ...groupShelf(viewers, (group, chooser) =>
        openViewers(home, group, chooser),
      ),
    }
    lastShelf.keep(updated)
    return updated
  }
  const discoverFilms = (
    screen: Extract<Screen, { kind: 'shelf' }>,
    filters: Filters,
    focusSearch = false,
    save = false,
    { text, highlight }: { text?: string; highlight?: string } = {},
  ) => {
    setSelected(undefined)
    if (text !== undefined && screen.search) {
      const local = localGalleryEdit(screen.search, text)
      if (local) {
        setScreen({ ...screen, search: local })
        return
      }
    }
    const current = device.television
      ? screen
      : changeGroup(
          screen,
          discoveryViewers(screen.viewers[0], screen.profiles, filters),
        )
    const input = galleryVisit(current.search, filters, text)
    const finish = beginSearch(current, {
      ...input,
      memory: current.search?.memory,
      focusSearch,
    })
    async function loadCatalog() {
      const page = await catalogPage(
        network,
        screen.household,
        current.chooser.person,
        current.search,
        filters,
        save,
      )
      const visit = galleryVisit(current.search, page.filters, text)
      // A switch of kind restores the device's slot of that kind (#2714).
      const otherFilters =
        visit.otherFilters?.grupo === page.filters.grupo
          ? visit.otherFilters
          : undefined
      const loaded = {
        ...visit,
        memory: page.memory,
        otherFilters,
        focusSearch,
        highlight,
      }
      try {
        const results = await client.explore(
          current.viewers[0].person,
          page.filters,
        )
        return { ...loaded, films: results.films, results }
      } catch {
        return { ...loaded, status: 'failed' as const }
      }
    }
    finish(loadCatalog())
  }
  /** Explorar as she left it (#3416), its results read again behind: another
   * order waits for her tap, as when a prediction finishes. */
  function returnToSearch(shell: ShelfScreen, search: Search) {
    setSelected(undefined)
    setScreen({ ...returnToShelf(shell), search })
    const { filters, results } = search
    if (!filters || !results) return
    void client
      .explore(shell.viewers[0].person, filters)
      .then((next) =>
        setScreen((current) =>
          current.kind === 'shelf' && current.search?.results === results
            ? {
                ...current,
                search: { ...current.search, ...newer(results, next) },
              }
            : current,
        ),
      )
      // Read behind the results she sees, which stay; her next visit asks again.
      .catch(() => undefined)
  }
  return {
    liveSearch,
    openSearch,
    changeGroup,
    discoverFilms,
    returnToSearch,
  }
}
