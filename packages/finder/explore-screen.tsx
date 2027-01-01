// Explorar and Buscar: the search, the chips and the results.
import { Fragment, memo, useCallback, useMemo, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { button } from './app-buttons'
import { CalendarRead, ReleaseViews } from './release-calendar'
import type { CalendarSearch } from './episode-calendar'
import { kindFields } from './kind-choices'
import { client, device, openAtTmdb, openSource } from './app-device'
import { type ShelfScreen } from './app-screens'
import { shelfPlay } from './app-viewing'
import { highlightVisit } from './catalog-memory'
import { CardMenu, type Hold } from './card-menu'
import { TitleCard } from './cinema'
import { discoveryStatus, type Filters } from './discovery'
import { AT_TMDB, exploreBody, sectionsOf } from './release-list'
import { linesOf, ReleaseSections } from './release-sections'
import {
  DisplayChip,
  ExploreChips,
  FiltersChip,
  RateChip,
} from './explore-chips'
import { EXPLORE_WORDS } from './explore-words'
import { viewerFilters } from './filter-fields'
import { GridRating } from './grid-rating'
import { HeldGrid, MoreTitles } from './held-grid'
import { SORT_FACET } from './filter-facets'
import { restoreCard, cardLabel, gridProgress, withProgress } from './home'
import { NotOpened } from './not-opened'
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
import { type Pages } from './use-app'
import { posterGrid, searchGrid } from './viewport'

/** The results of Explorar, or of the TV's Buscar. */
export const ExplorePage = memo(Explore)

function Explore({
  screen,
  search,
  ...app
}: Pages['explore'] & { screen: ShelfScreen; search: Search }) {
  const {
    back,
    column,
    discoverFilms,
    liveSearch,
    marks,
    offline,
    openSearch,
    posterSize,
    rememberColumn,
    selected,
    setScreen,
    setSelected,
    snapshot,
    width,
  } = app
  const posters = posterGrid(width, device.television, posterSize)
  const { shelf } = screen
  const gridFilm = useMemo(
    () => gridProgress(shelf.unfinished),
    [shelf.unfinished],
  )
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
        liveSearch(
          screen,
          query,
          query === search.query.trim() ? search.suggestion : undefined,
        )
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
  const calendar = search.calendar
  const readCalendar = useCallback(
    () => client.calendar(person, calendar ?? {}),
    [calendar, person],
  )
  const savedKey = search.filters
    ? pageKey('explorar', exploreBody(person, search.filters))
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
  // The poster of the skeleton, inside its card's ring on the TV's Buscar.
  const keys = searchGrid(width)
  const waiting =
    device.television && !search.filters
      ? { poster: keys.cardWidth - 12, count: 2 * keys.columns }
      : { poster: posters.cardWidth, count: 2 * posters.columns }
  const messages = (
    <>
      {search.status === 'pending' && <ResultsSkeleton {...waiting} />}
      {search.status === 'short' && (
        <Text className={label}>Digite pelo menos duas letras ou números.</Text>
      )}
      {search.status === 'failed' && <NotOpened again={retry} />}
      {!status && search.films?.length === 0 && (
        <Text className={label}>Nenhum título encontrado.</Text>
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
    if (item.outside) return openAtTmdb(item.outside)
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
    select?: () => void,
  ) => (
    <CardMenu
      key={item.id}
      film={withProgress(item, shelf.unfinished ?? [])}
      row="explore"
      marks={marks}
      tv={device.television}
      dots={!posters.posters}
      select={select ?? (() => openResult(item))}
      resume={() => playResult(item)}
    >
      {card}
    </CardMenu>
  )
  const change = (query: string) =>
    search.live
      ? liveSearch(screen, query)
      : setScreen({ ...screen, search: { query } })
  const changeView = (next: CalendarSearch) => {
    if (!next.vista && !calendar) return
    setSelected(undefined)
    if (!next.vista) {
      const { tipo, 'sem-tipo': excluded, ...rest } = applied
      if (tipo !== next.tipo || excluded !== next['sem-tipo'])
        return explore({ ...rest, ...kindFields(next) })
    }
    setScreen({
      ...screen,
      search: {
        ...search,
        calendar: next.vista ? next : undefined,
        broadcast: undefined,
        highlight: undefined,
      },
    })
  }
  if (calendar?.vista)
    return (
      <CalendarRead
        key={JSON.stringify([person, calendar])}
        search={calendar}
        read={readCalendar}
        change={changeView}
        broadcast={search.broadcast}
        source={openSource}
        open={(item) => {
          setScreen({
            ...screen,
            from: undefined,
            fromSession: undefined,
            search: { ...search, broadcast: item.id },
            film: {
              kind: 'show',
              id: item.show,
              title: item.title,
              newSeason: item.season ?? undefined,
            },
          })
        }}
      />
    )
  if (device.television && !search.filters) {
    const gallery = keyboardGallery(search)
    return (
      <TitleSearch
        live={!!search.live}
        value={search.query}
        change={change}
        submit={submit}
      >
        {(field) => (
          <TvSearch
            field={field}
            selected={selected}
            scope={
              search.suggestion
                ? search.suggestion.tag
                  ? 'Por tema'
                  : 'Por pessoa'
                : searchScope(search.query)
            }
            suggestions={search.suggestions}
            choose={(text, filters) => liveSearch(screen, text, filters)}
            films={films.map((item) =>
              withProgress(item, shelf.unfinished ?? []),
            )}
            open={openResult}
            menu={resultMenu}
          >
            {kept && (
              <Text className={label}>Salvo em {savedOn(kept.savedAt)}</Text>
            )}
            {kept?.changed && button('Ver nova ordem', retry)}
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
  const resultCard = (item: Film) => {
    const film = gridFilm(item)
    const card = (hold?: Hold) => (
      <Choice
        {...hold}
        accessibilityLabel={
          cardLabel(film) + (item.outside ? ', ' + AT_TMDB.link : '')
        }
        card
        width={posters.cardWidth}
        preferred={
          device.television &&
          !highlight &&
          !returned &&
          item.id === first?.id &&
          !unfinished.some((played) => played.id === item.id)
        }
        onPress={() => openResult(item)}
      >
        <TitleCard
          caption={!posters.posters}
          lettering
          film={film}
          release={item.release}
          outside={!!item.outside}
        />
      </Choice>
    )
    // Out of the Catálogo there is nothing of hers to do with it.
    return item.outside ? (
      <Fragment key={item.id}>{card()}</Fragment>
    ) : (
      resultMenu(item, card)
    )
  }
  // With no title at all, the status says so.
  const sections = films.length
    ? sectionsOf(films, search.results?.sections)
    : []
  // Explorar's two rows (#2716, spec #2709 D5): the search with Filtros
  // and Ordenar (#2942), then the chip row, which Dar notas opens (#2970).
  // No Voltar (Back and the tabs leave), no big heading and no count line
  // over the cards.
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
            <Text className={label}>Buscar filmes, séries e animes</Text>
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
            destaque={filters.destaque}
            television={device.television}
            preferred={returned === SORT_FACET}
            onPress={() => editFilters(SORT_FACET)}
          />
        )}
      </View>
      {search.filters && (
        <>
          {rater && marks && rating?.film && (
            <GridRating
              key={JSON.stringify([rater.person, rating.film.id])}
              profile={rater}
              film={marks.film(rating.film)}
              marks={marks}
              close={() =>
                setScreen((current) =>
                  current !== screen
                    ? current
                    : {
                        ...screen,
                        search: { ...search, rating: { person: rater.person } },
                      },
                )
              }
            />
          )}
          {status && search.results?.chrome && (
            <ExploreChips
              chrome={search.results.chrome}
              filters={search.filters}
              facet={editFilters}
              highlight={highlight}
              picked={search.highlight}
              lead={
                rater && (
                  <RateChip
                    name={rater.name}
                    rating={!!rating}
                    onPress={() => (rating ? back() : rate())}
                  />
                )
              }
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
        </>
      )}
      {search.results &&
        !search.status &&
        search.query === applied.q &&
        canExpand(applied, search.results) && (
          <Choice onPress={() => explore(catalogSearch(applied))}>
            <Text className={label}>{EXPLORE_WORDS.everywhere}</Text>
          </Choice>
        )}
      {filters?.destaque === 'lancamentos' && !filters.grupo && (
        <ReleaseViews
          animeCalendar={search.results?.animeCalendar}
          search={kindFields(filters)}
          change={changeView}
        />
      )}
      {messages}
      <HeldGrid
        columns={posters.columns}
        count={
          sections.length
            ? linesOf(sections, posters.columns) * posters.columns
            : films.length
        }
      >
        {sections.length ? (
          <ReleaseSections sections={sections} card={resultCard} />
        ) : (
          <Shelf
            films={films}
            grid={(items, render) => items.map(render)}
            card={resultCard}
          />
        )}
      </HeldGrid>
      {search?.results?.next && (
        <MoreTitles
          onPress={() =>
            explore({
              ...search.filters,
              cursor: search.results?.next ?? '',
            })
          }
        />
      )}
    </>
  )
}
