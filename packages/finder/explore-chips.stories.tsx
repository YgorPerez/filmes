import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { TitleCard } from './cinema'
import { DisplayChip, ExploreChips, FiltersChip } from './explore-chips'
import {
  EXPLORE_HIGHLIGHTS,
  exploreChrome,
  type ExploreOptions,
} from './explore-chrome'
import { EXPLORE_WORDS } from './explore-words'
import type { Filters } from './discovery'
import { gallerySearch } from './filter-query'
import { FILMS } from './story-films'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { SearchField } from './search-field'
import { TitleSearch } from './title-search'
import type { PosterSize } from './poster-size'
import { pageWidth, posterGrid } from './viewport'
import { useViewport } from './viewport-root'

// Explorar on the phone and the TV (#2716, spec #2709 D5): two rows over
// the cards, as `explore-screen.tsx` lays them out. The search with Filtros,
// Ordenar (#2942) and the quiet Dar notas, then the chip row in `EXPLORE_ROW`'s order: the kind,
// the Destaques, the quick filters and what is on. Lançamentos
// and Chegou show the Destaque on, with no filter of the Galeria. In her shell, on
// the Explorar tab (#2723). On the TV, the search is a button until she
// searches; then it is the field with Buscar beside it.

export default {
  title: 'Screens/Explorar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const OPTIONS: ExploreOptions = {
  genres: [
    { id: 'Drama', label: 'Drama' },
    { id: 'Comedy', label: 'Comédia' },
  ],
  moods: [],
  countries: [],
  languages: [],
  services: [{ id: 8, name: 'Netflix' }],
  awards: [],
  curatedLists: [],
  tags: [],
  topRated: { size: 250 },
  serviceRow: [{ id: 8, name: 'Netflix', logo: null }],
}

const press = () => undefined

/** The facet the last chip opened, for the play below. */
let opened: string | undefined
const openFacet = (key: string) => {
  opened = key
}

function Explore({
  filters,
  television,
  size = 'medium',
}: {
  filters: Filters
  television: boolean
  size?: PosterSize
}) {
  const highlight = EXPLORE_HIGHLIGHTS.find((key) => key === filters.destaque)
  const chrome = exploreChrome(gallerySearch(filters), OPTIONS, {
    arrivals: true,
    ...(highlight && { highlight }),
  })
  const query = filters.q ?? ''
  const { width } = useViewport()
  const { cardWidth, posters } = posterGrid(
    pageWidth(width, television),
    television,
    size,
  )
  return (
    <ScreenFrame television={television} tab="explore" layout="wide">
      <View className="flex-row items-center gap-2">
        {television && !query ? (
          <Choice onPress={press}>
            <Text className={label}>Buscar filmes e séries</Text>
          </Choice>
        ) : (
          <TitleSearch value={query} change={press} submit={press}>
            {(field) => (
              <>
                <View className="flex-1">
                  <SearchField
                    field={
                      television ? field : { ...field, placeholder: 'Buscar' }
                    }
                    television={television}
                    level
                  />
                </View>
                {television && (
                  <Choice onPress={press}>
                    <Text className={label}>Buscar</Text>
                  </Choice>
                )}
              </>
            )}
          </TitleSearch>
        )}
        <FiltersChip filters={filters} onPress={press} />
        <DisplayChip
          sort={chrome.sort}
          television={television}
          onPress={() => openFacet('ordem')}
        />
        {!highlight && (
          <Choice quiet compact={!television} onPress={press}>
            <Text className={link}>
              {television ? EXPLORE_WORDS.rate : '★'}
            </Text>
          </Choice>
        )}
      </View>
      <ExploreChips
        chrome={chrome}
        filters={filters}
        apply={press}
        open={press}
        facet={openFacet}
        television={television}
      />
      <View className="flex-row flex-wrap gap-3">
        {FILMS.map((film) => (
          <View key={film.id} style={{ width: cardWidth }}>
            <TitleCard film={film} caption={!posters} lettering />
          </View>
        ))}
      </View>
    </ScreenFrame>
  )
}

const FILTERED = { tipo: 'filme', genero: 'Drama', ordem: 'nota' }
const RELEASES = { destaque: 'lancamentos' }
const ARRIVALS = { destaque: 'chegou' }

export const Phone = {
  ...phone,
  render: () => <Explore filters={FILTERED} television={false} />,
}

/** Four to a line are posters alone (#2942). */
export const PhoneSmallPosters = {
  ...phone,
  render: () => <Explore filters={{}} television={false} size="small" />,
}

/** Ordenar stands beside Filtros, whatever the chips do, and opens the
 * order with the size of the posters (#2942). */
export const PhoneOrder = {
  ...phone,
  render: () => <Explore filters={FILTERED} television={false} />,
  play: async ({ canvas, userEvent }: Play) => {
    opened = undefined
    const order = canvas.getByLabelText('Ordenar e exibir: Nota do IMDb')
    const { left, right, height } = order.getBoundingClientRect()
    if (left < 0 || right > window.innerWidth || height < 44)
      throw new Error('Ordenar is cut or too small')
    await userEvent.click(order)
    if (opened !== 'ordem') throw new Error('Ordenar did not open the order')
  },
}

export const TV = {
  ...tv,
  render: () => <Explore filters={FILTERED} television />,
}

export const TVSearching = {
  ...tv,
  render: () => <Explore filters={{ ...FILTERED, q: 'farol' }} television />,
}

export const PhoneReleases = {
  ...phone,
  render: () => <Explore filters={RELEASES} television={false} />,
}

export const TVReleases = {
  ...tv,
  render: () => <Explore filters={RELEASES} television />,
}

export const PhoneArrivals = {
  ...phone,
  render: () => <Explore filters={ARRIVALS} television={false} />,
}

export const TVArrivals = {
  ...tv,
  render: () => <Explore filters={ARRIVALS} television />,
}

type Play = {
  canvas: {
    getByText: (text: RegExp) => HTMLElement
    getByLabelText: (text: string) => HTMLElement
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Gênero opens its facet's full screen (#2770), no menu over the row. */
async function genreChip({ canvas, userEvent }: Play) {
  opened = undefined
  await userEvent.click(canvas.getByText(/^Gênero.*›$/))
  if (opened !== 'genero') throw new Error('Gênero did not open its facet')
  if (document.body.textContent?.includes('Comédia'))
    throw new Error('A menu opened over the row')
}

export const PhoneGenreChip = {
  ...phone,
  render: () => <Explore filters={FILTERED} television={false} />,
  play: genreChip,
}

export const TVGenreChip = {
  ...tv,
  render: () => <Explore filters={FILTERED} television />,
  play: genreChip,
}
