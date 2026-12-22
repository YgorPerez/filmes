import { Text, View } from 'react-native'
import { Choice, link } from './access'
import { TitleCard } from './cinema'
import { ExploreChips, FiltersChip } from './explore-chips'
import { exploreChrome, type ExploreOptions } from './explore-chrome'
import { EXPLORE_WORDS } from './explore-words'
import type { Filters } from './discovery'
import { gallerySearch } from './filter-query'
import { FILMS } from './story-films'
import { framed, phone, tv } from './story-rooms'
import { Input } from './ui/input'

// Explorar on the phone and the TV (#2716, spec #2709 D5): two rows over
// the cards, as `index.tsx` lays them out. The search with Filtros and the
// quiet Dar notas, then the chip row in `EXPLORE_ROW`'s order: the kind,
// the Destaques, the quick filters, Ordenar and what is on. Lançamentos
// shows the Destaque on, with no filter of the Galeria.

export default { title: 'Screens/Explorar', decorators: [framed] }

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

function Explore({
  filters,
  television,
}: {
  filters: Filters
  television: boolean
}) {
  const highlight =
    filters.destaque === 'lancamentos' ? ('lancamentos' as const) : undefined
  const chrome = exploreChrome(gallerySearch(filters), OPTIONS, {
    ...(highlight && { highlight }),
  })
  const width = television ? 180 : 144
  return (
    <View className="gap-3 p-4">
      <View className="flex-row items-center gap-2">
        <View className="flex-1">
          <Input
            accessibilityLabel="Buscar no Catálogo"
            placeholder="Buscar um título"
          />
        </View>
        <FiltersChip
          filters={filters}
          television={television}
          onPress={press}
        />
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
        television={television}
      />
      <View className="flex-row flex-wrap gap-3">
        {FILMS.map((film) => (
          <View key={film.id} style={{ width }}>
            <TitleCard film={film} tv={television} />
          </View>
        ))}
      </View>
    </View>
  )
}

const FILTERED = { tipo: 'filme', genero: 'Drama', ordem: 'nota' }
const RELEASES = { destaque: 'lancamentos' }

export const Phone = {
  ...phone,
  render: () => <Explore filters={FILTERED} television={false} />,
}

export const TV = {
  ...tv,
  render: () => <Explore filters={FILTERED} television />,
}

export const PhoneReleases = {
  ...phone,
  render: () => <Explore filters={RELEASES} television={false} />,
}

export const TVReleases = {
  ...tv,
  render: () => <Explore filters={RELEASES} television />,
}
