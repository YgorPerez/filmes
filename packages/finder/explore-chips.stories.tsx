import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { TitleCard } from './cinema'
import { ExploreChips, FiltersChip } from './explore-chips'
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
import { catalogLayout, pageWidth } from './viewport'
import { useViewport } from './viewport-root'

// Explorar on the phone and the TV (#2716, spec #2709 D5): two rows over
// the cards, as `explore-screen.tsx` lays them out. The search with Filtros and the
// quiet Dar notas, then the chip row in `EXPLORE_ROW`'s order: the kind,
// the Destaques, the quick filters, Ordenar and what is on. Lançamentos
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
}: {
  filters: Filters
  television: boolean
}) {
  const highlight = EXPLORE_HIGHLIGHTS.find((key) => key === filters.destaque)
  const chrome = exploreChrome(gallerySearch(filters), OPTIONS, {
    arrivals: true,
    ...(highlight && { highlight }),
  })
  const query = filters.q ?? ''
  const { width } = useViewport()
  const { cardWidth } = catalogLayout(pageWidth(width, television), television)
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
                  <SearchField field={field} television={television} />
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
        {!highlight && (
          <Choice quiet compact={!television} onPress={press}>
            <Text className={link}>{EXPLORE_WORDS.rate}</Text>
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
            <TitleCard film={film} />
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
  canvas: { getByText: (text: RegExp) => HTMLElement }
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
