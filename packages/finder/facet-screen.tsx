// The page of a studio, a country or a language in the phone app (#3818): what opens from it and its filters, around
// the page itself (`facet-view.tsx`).
import { memo } from 'react'
import { Share } from 'react-native'
import { Choice } from './access'
import { device } from './app-device'
import { facetScreen, type FacetScreen } from './app-screens'
import { shelfPlay } from './app-viewing'
import { CardMenu } from './card-menu'
import { TitleCard } from './cinema'
import type { Filters } from './discovery'
import { FACET_PARAM, facetHref } from './facet-page'
import { filteredOver } from './facet-titles'
import { FacetView } from './facet-view'
import { editsFilters, FilterRoute } from './filter-route'
import { cardLabel, returnToShelf, withProgress } from './home'
import type { Film } from './screens'
import { toast } from './toast'
import type { Pages } from './use-app'
import { facetReads, useFacetTitles } from './use-facet-titles'
import { posterGrid } from './viewport'

type Props = Pages['facet'] & { screen: FacetScreen }

/** The page, or its filters on their own route. */
export const FacetPage = memo(function FacetPage(props: Props) {
  return props.screen.search.editing ? (
    <FacetFilters {...props} />
  ) : (
    <FacetTitlesPage {...props} />
  )
})

const chooserOf = ({ back }: FacetScreen) => back.chooser.person

function FacetTitlesPage({ screen, ...app }: Props) {
  const { back, exploreFrom, marks, posterSize, setScreen, width } = app
  const { facet, name, search } = screen
  const shell = returnToShelf(screen.back)
  const read = useFacetTitles(
    facet,
    chooserOf(screen),
    search.filters,
    true,
    search.results,
  )
  const posters = posterGrid(width, false, posterSize)
  const { attendees, view } = shelfPlay(app, shell)
  const unfinished = shell.shelf.unfinished ?? []
  const results = filteredOver(read)
  // TMDB's address of a studio of the Catálogo reads as the Catálogo's (#3819).
  const { id } = read.last?.page ?? facet
  const show = (filters: Filters, highlight?: string) =>
    setScreen({
      ...screen,
      search: { query: '', filters, highlight, results: read.last },
    })
  // Back from it brings her here again.
  const open = (film: Film) => setScreen({ ...shell, film, from: screen })
  const card = (item: Film) => {
    const film = withProgress(marks?.film(item) ?? item, unfinished)
    const { episode } = unfinished.find((each) => each.id === film.id) ?? {}
    return (
      <CardMenu
        key={film.id}
        film={film}
        row="facet"
        marks={marks}
        tv={false}
        dots={!posters.posters}
        select={() => open(film)}
        resume={() => view(film.id, episode, attendees, film)}
      >
        {(hold) => (
          <Choice
            {...hold}
            accessibilityLabel={cardLabel(film)}
            card
            width={posters.cardWidth}
            onPress={() => open(film)}
          >
            <TitleCard caption={!posters.posters} lettering film={film} />
          </Choice>
        )}
      </CardMenu>
    )
  }
  return (
    <FacetView
      facet={facet}
      name={name}
      filters={search.filters}
      read={read}
      posters={posters}
      picked={search.highlight}
      card={card}
      back={back}
      share={() =>
        void Share.share({ message: device.origin + facetHref(facet) }).catch(
          () => toast('Não foi possível compartilhar. Tente novamente.'),
        )
      }
      explore={() => exploreFrom(screen, { [FACET_PARAM[facet.kind]]: id })}
      edit={(facet) =>
        results &&
        setScreen({
          ...screen,
          name: results.page?.name ?? name,
          search: {
            ...search,
            results,
            editing: true,
            facet,
            straight: facet !== undefined || undefined,
          },
        })
      }
      apply={show}
    />
  )
}

/** Explorar's Filtros, over the titles of the page alone. */
function FacetFilters({
  back,
  choosePosters,
  posterSize,
  screen,
  setScreen,
  width,
}: Props) {
  const { facet, name, search } = screen
  if (!editsFilters(search)) return null
  const { filters, results, straight } = search
  const draft = search.draft ?? { filters, found: [] }
  const withDraft = (next: Partial<FacetScreen['search']>) =>
    setScreen({ ...screen, search: { ...search, draft, ...next } })
  return (
    <FilterRoute
      reads={facetReads(facet).kept}
      profiles={screen.back.profiles}
      person={chooserOf(screen)}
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
          ...facetScreen(screen.back, facet, { name, filters: draft.filters }),
          search: {
            query: '',
            filters: draft.filters,
            // The page keeps its header while the new titles come.
            results,
            // The row then shows the chip she came from.
            highlight: straight ? search.facet : undefined,
          },
        })
      }
    />
  )
}
