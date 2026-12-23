// Explorar and Buscar: the search, the chips and the results.
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { button } from './app-buttons'
import { device, liveClient } from './app-device'
import { type ShelfScreen } from './app-screens'
import { shelfPlay } from './app-viewing'
import { highlightVisit } from './catalog-memory'
import { CardMenu, type Hold } from './card-menu'
import { TitleCard } from './cinema'
import { discoveryStatus, type Filters } from './discovery'
import { DisplayChip, ExploreChips, FiltersChip } from './explore-chips'
import { EXPLORE_WORDS } from './explore-words'
import { viewerFilters } from './filter-fields'
import { GridRating } from './grid-rating'
import { HeldGrid } from './poster-grid'
import { SORT_FACET } from './filter-facets'
import { restoreCard, cardLabel, withProgress } from './home'
import { savedOn, pageKey } from './page-cache'
import { ResultsSkeleton } from './page-skeleton'
import { Shelf, type Film } from './screens'
import { SearchField } from './search-field'
import {
  canExpand,
  catalogSearch,
  titleFilters,
  searchEntry,
  preferredHighlight,
  galleryText,
  chipVisit,
  keyboardGallery,
  TitleSearch,
  type Search,
} from './title-search'
import { TvSearch } from './tv-search'
import { searchScope } from './tv-title-search'
import { type App } from './use-app'

/** The results of Explorar, or of the TV's Buscar. */
export function explorePage(app: App, screen: ShelfScreen, search: Search) {
  const {
    back,
    column,
    discoverFilms,
    liveSearch,
    marks,
    offline,
    openSearch,
    posters,
    rememberColumn,
    selected,
    setScreen,
    setSelected,
    snapshot,
  } = app
  const { shelf } = screen
  const { viewers, attendees, chooser, films, unfinished, view } = shelfPlay(
    app,
    screen,
  )
  const status =
    search.results &&
    discoveryStatus(
      search.offered ? { ...search.results, computing: false } : search.results,
    )
  const explore = (filters: Filters) => discoverFilms(screen, filters)
  const initialFilters = viewerFilters(viewers)
  const applied = search.filters ?? initialFilters
  function submit(query: string) {
    if (search.live) {
      if (search.status === 'failed' || query !== search.query.trim())
        liveSearch(screen, query)
      return
    }
    setSelected(undefined)
    if (query && query.replace(/[^\p{L}\p{N}]/gu, '').length < 2) {
      setScreen({
        ...screen,
        search: { ...search, filters: applied, query, status: 'short' },
      })
      return
    }
    explore(titleFilters(applied, query))
  }
  const first =
    unfinished[0] ?? restoreCard(films, selected, selected ? column : 0)
  const find = () => openSearch(screen)
  const person = screen.viewers[0].person
  const savedKey = search.filters
    ? pageKey('explorar', { person, filters: search.filters })
    : pageKey('buscar', { person, query: search.query.trim() })
  const kept = search.films && snapshot?.key === savedKey ? snapshot : undefined
  const retry = () =>
    search.filters ? explore(search.filters) : submit(search.query)
  // The TV's closed field stays a button when a title comes back (#2884).
  const asked = searchEntry(search, device.television)
  const entry = selected && asked !== 'shortcut' ? 'field' : asked
  // Back from the filters, the TV's focus is on what opened them (#2918).
  const { returned } = search
  const highlight = preferredHighlight(
    search.results?.chrome,
    selected || returned ? undefined : search.highlight,
    device.television,
  )
  const filters = search.filters
  const rater = screen.viewers.find(
    (v) => v.person === chooser.person && !v.locked,
  )
  const rating =
    rater && search.rating?.person === rater.person ? search.rating : undefined
  const rate = (film?: Film) => {
    if (!rater || !search) return
    setScreen({
      ...screen,
      search: { ...search, rating: { person: rater.person, film } },
    })
  }
  const type = (query: string) => {
    discoverFilms(screen, galleryText(applied, query), false, false, {
      text: query,
    })
  }
  const messages = (
    <>
      {search.status === 'pending' && (
        <ResultsSkeleton
          poster={posters.cardWidth}
          count={2 * posters.columns}
        />
      )}
      {search.status === 'short' && (
        <Text className={label}>Digite pelo menos duas letras ou números.</Text>
      )}
      {search.status === 'failed' && (
        <Text className={label}>Não foi possível buscar agora.</Text>
      )}
      {!status && search.films?.length === 0 && (
        <Text className={label}>Nenhum filme ou série encontrado.</Text>
      )}
    </>
  )
  const rememberResult = (item: Film) => {
    const index = films.indexOf(item)
    rememberColumn(index < 0 ? undefined : index)
    setSelected(item.id)
  }
  const openResult = (item: Film) => {
    rememberResult(item)
    if (rating) return rate(item)
    setScreen({
      ...screen,
      film: item,
      search: {
        ...search,
        focusSearch: false,
        returned: undefined,
        query: search.query || applied.q || '',
      },
    })
  }
  const playResult = (item: Film) => {
    rememberResult(item)
    view(
      item.id,
      shelf.unfinished?.find((f) => f.id === item.id)?.episode,
      attendees,
      item,
    )
  }
  const resultMenu = (
    item: Film,
    card: (hold: Hold) => ReactNode,
    inline = false,
  ) => (
    <CardMenu
      key={item.id}
      film={withProgress(item, shelf.unfinished ?? [])}
      row="explore"
      marks={marks}
      tv={device.television}
      inline={inline}
      dots={!posters.posters}
      select={() => openResult(item)}
      resume={() => playResult(item)}
    >
      {card}
    </CardMenu>
  )
  const change = (query: string) =>
    search.live
      ? liveSearch(screen, query)
      : setScreen({ ...screen, search: { query } })
  if (device.television && !search.filters) {
    const gallery = keyboardGallery(search)
    return (
      <TitleSearch value={search.query} change={change} submit={submit}>
        {(field) => (
          <TvSearch
            field={field}
            selected={selected}
            films={films.map((item) =>
              withProgress(item, shelf.unfinished ?? []),
            )}
            open={openResult}
            menu={(item, result) => resultMenu(item, result, true)}
          >
            {kept && (
              <Text className={label}>Salvo em {savedOn(kept.savedAt)}</Text>
            )}
            {kept?.changed && button('Ver nova ordem', retry)}
            {search.status === 'slow' && button('Tentar novamente', retry)}
            <Text className={label}>{searchScope(search.query)}</Text>
            {gallery && button(gallery.label, () => explore(gallery.filters))}
            {messages}
          </TvSearch>
        )}
      </TitleSearch>
    )
  }
  /** Filtros, or a chip of the row straight into its facet (#2770). */
  const editFilters = (facet?: string) =>
    setScreen({
      ...screen,
      search: {
        ...search,
        editing: true,
        facet,
        straight: facet !== undefined || undefined,
        draft: undefined,
      },
    })
  // Explorar's two rows (#2716, spec #2709 D5): the search with Filtros,
  // Ordenar (#2942) and the quiet Dar notas, then the chip row. No Voltar (Back and the
  // tabs leave), no big heading and no count line over the cards.
  return (
    <>
      {kept && (device.television || offline) && (
        <Text className={label}>Salvo em {savedOn(kept.savedAt)}</Text>
      )}
      {search.offered
        ? button('Ver nova ordem', () => {
            const results = search.offered
            if (results)
              setScreen({
                ...screen,
                search: {
                  ...search,
                  results,
                  films: results.films,
                  offered: undefined,
                },
              })
          })
        : kept?.changed && button('Ver nova ordem', retry)}
      {search.status === 'slow' && button('Tentar novamente', retry)}
      <View
        accessibilityLabel={filters ? EXPLORE_WORDS.title : undefined}
        style={{
          flexDirection: 'row',
          gap: 8,
          alignItems: 'center',
          maxWidth: device.television ? 960 : undefined,
        }}
      >
        {entry === 'shortcut' ? (
          <Choice onPress={find}>
            <Text className={label}>Buscar filmes e séries</Text>
          </Choice>
        ) : (
          <TitleSearch value={search.query} change={type} submit={type}>
            {(field) => (
              <>
                <View style={{ flex: 1 }}>
                  <SearchField
                    // The phone's row leaves the long words no room
                    // beside Filtros (#2885).
                    field={
                      device.television
                        ? field
                        : { ...field, placeholder: 'Buscar' }
                    }
                    television={device.television}
                    start={entry === 'focus'}
                    level
                  />
                </View>
                {device.television && (
                  <Choice
                    preferred={!highlight && !films.length && !!field.value}
                    onPress={() => field.search()}
                  >
                    <Text className={label}>Buscar</Text>
                  </Choice>
                )}
              </>
            )}
          </TitleSearch>
        )}
        {filters && status && (
          <FiltersChip
            filters={filters}
            preferred={
              returned === 'filters' ||
              (!returned && !search.results?.chrome && !films.length)
            }
            onPress={() => editFilters()}
          />
        )}
        {filters && status && (
          <DisplayChip
            sort={search.results?.chrome?.sort}
            television={device.television}
            preferred={returned === SORT_FACET}
            onPress={() => editFilters(SORT_FACET)}
          />
        )}
        {filters && rater && !search.status && !filters.destaque && (
          <Choice
            quiet
            compact={!device.television}
            selected={!!rating}
            accessibilityLabel={
              (rating ? 'Concluir' : EXPLORE_WORDS.rate) + ', ' + rater.name
            }
            onPress={() => (rating ? back() : rate())}
          >
            <Text className={rating ? label : link}>
              {rating
                ? 'Concluir'
                : device.television
                  ? EXPLORE_WORDS.rate
                  : '★'}
            </Text>
          </Choice>
        )}
      </View>
      {search.filters && (
        <>
          {rater && rating?.film && (
            <GridRating
              key={JSON.stringify([rater.person, rating.film.id])}
              profile={rater}
              film={rating.film}
              client={liveClient}
              close={(value) => {
                const id = rating.film?.id
                const update = (item: Film) =>
                  item.id === id && value !== undefined
                    ? { ...item, seen: value }
                    : item
                setScreen((current) =>
                  current !== screen
                    ? current
                    : {
                        ...screen,
                        search: {
                          ...search,
                          rating: { person: rater.person },
                          films: search.films?.map(update),
                          results: search.results && {
                            ...search.results,
                            films: search.results.films.map(update),
                          },
                        },
                      },
                )
              }}
            />
          )}
          {status && search.results?.chrome && (
            <ExploreChips
              chrome={search.results.chrome}
              filters={search.filters}
              facet={editFilters}
              highlight={highlight}
              apply={(next, key) =>
                discoverFilms(
                  screen,
                  titleFilters(
                    chipVisit(
                      applied,
                      next,
                      { memory: search.memory, left: search.otherFilters },
                      key,
                    ),
                    search.query,
                  ),
                  false,
                  true,
                  { highlight: key },
                )
              }
              open={(next) =>
                discoverFilms(
                  screen,
                  highlightVisit(search.memory ?? {}, next),
                  false,
                  true,
                )
              }
              television={device.television}
              preferred={!highlight && !returned && !films.length}
              returned={returned}
            />
          )}
          {status?.notice && <Text className={label}>{status.notice}</Text>}
          {status && !films.length && (
            <Text className={label}>{status.title}</Text>
          )}
          {search.status === 'failed' && (
            <Choice preferred onPress={() => explore(search.filters ?? {})}>
              <Text className={label}>Tentar novamente</Text>
            </Choice>
          )}
        </>
      )}
      {search.results &&
        !search.status &&
        search.query === applied.q &&
        canExpand(applied, search.results) && (
          <Choice onPress={() => explore(catalogSearch(applied))}>
            <Text className={label}>Buscar em todo o catálogo</Text>
          </Choice>
        )}
      {messages}
      <HeldGrid columns={posters.columns} count={films.length}>
        <Shelf
          films={films}
          grid={(items, render) => items.map(render)}
          card={(item) =>
            resultMenu(item, (hold) => (
              <Choice
                {...hold}
                accessibilityLabel={cardLabel(
                  withProgress(item, shelf.unfinished ?? []),
                )}
                card
                width={posters.cardWidth}
                preferred={
                  device.television &&
                  !highlight &&
                  !returned &&
                  item.id === first?.id &&
                  !unfinished.some((film) => film.id === item.id)
                }
                onPress={() => openResult(item)}
              >
                <TitleCard
                  menu={!posters.posters}
                  caption={!posters.posters}
                  lettering
                  film={withProgress(item, shelf.unfinished ?? [])}
                />
              </Choice>
            ))
          }
        />
      </HeldGrid>
      {search?.results?.next && (
        <Choice
          onPress={() =>
            explore({
              ...search.filters,
              cursor: search.results?.next ?? '',
            })
          }
        >
          <Text className={label}>Mais resultados</Text>
        </Choice>
      )}
    </>
  )
}
