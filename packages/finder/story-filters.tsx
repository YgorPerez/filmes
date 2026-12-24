import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import type { Filters, Group } from './discovery'
import { back, openFacet, type FilterNavigation } from './filter-navigation'
import { exploreChrome } from './explore-chrome'
import { GALLERY_YEARS } from './filter-fields'
import { LIST_FILTERS, SORT_LABELS } from './filter-options'
import { FilterScreen } from './filter-screens'
import { DEFAULT_POSTER_SIZE } from './poster-size'

// The filters' two screens for the stories (#2770, #2723): Screens/Filtros
// (the facets) and Screens/Faceta (one facet), with the Galeria's facets
// and some of them on. In the app each is a route of its own; here the
// story holds the level, and Voltar (the remote's Back on the TV) goes up
// one. The count is the story's.

const GROUPS: Group[] = [
  {
    key: 'tipo',
    title: 'Tipo',
    exclude: 'sem-tipo',
    options: [
      { value: 'filme', label: 'Filmes' },
      { value: 'serie', label: 'Séries' },
      { value: 'anime', label: 'Anime' },
    ],
  },
  {
    key: 'genero',
    title: 'Gênero',
    exclude: 'sem-genero',
    options: [
      'Ação',
      'Animação',
      'Aventura',
      'Comédia',
      'Crime',
      'Documentário',
      'Drama',
      'Fantasia',
      'Faroeste',
      'Ficção científica',
      'Guerra',
      'Mistério',
      'Musical',
      'Romance',
      'Suspense',
      'Terror',
    ].map((label) => ({ value: label, label })),
  },
  {
    key: 'clima',
    title: 'Clima',
    exclude: 'sem-clima',
    options: ['leve', 'pra rir', 'tenso', 'romântico', 'sombrio', 'épico'].map(
      (label) => ({ value: label, label }),
    ),
  },
  {
    key: 'nota',
    title: 'Nota mínima no IMDb',
    exclude: 'sem-nota',
    single: true,
    options: ['6', '7', '8'].map((n) => ({ value: n, label: `${n} ou mais` })),
  },
  {
    key: 'decada',
    title: LIST_FILTERS.year,
    exclude: 'sem-decada',
    options: [
      ...GALLERY_YEARS.map((value) => ({
        value,
        label: LIST_FILTERS.years[value],
      })),
      ...[2020, 2010, 2000, 1990, 1980, 1970].map((year) => ({
        value: String(year),
        label: LIST_FILTERS.decadeOf(year),
      })),
    ],
  },
  {
    key: 'servico',
    title: 'Onde assistir',
    exclude: 'sem-servico',
    options: [
      { value: '8', label: 'Netflix' },
      { value: '337', label: 'Disney+' },
      { value: '119', label: 'Prime Video' },
    ],
  },
  {
    key: 'pais',
    title: 'País',
    exclude: 'sem-pais',
    options: [
      { value: 'Q155', label: 'Brasil' },
      { value: 'Q142', label: 'França' },
      { value: 'Q30', label: 'Estados Unidos' },
    ],
  },
  {
    key: 'ordem',
    title: 'Ordem',
    options: Object.entries(SORT_LABELS).map(([value, label]) => ({
      value,
      label,
    })),
  },
  { key: 'com', title: 'Diretor ou ator', lookup: true, options: [] },
  {
    key: 'visto',
    title: 'Já vi?',
    options: [
      { value: 'sim', label: 'Já vi' },
      { value: 'nao', label: 'Não vi' },
    ],
  },
]

/** The row's quick chips, as the server sends them. */
const QUICK = exploreChrome(
  {},
  {
    genres: (GROUPS[1]?.options ?? []).map(({ value, label }) => ({
      id: value,
      label,
    })),
    moods: [],
    countries: [],
    languages: [],
    services: [],
    awards: [],
    curatedLists: [],
    tags: [],
    topRated: { size: 250 },
    serviceRow: [{ id: 8, name: 'Netflix', logo: null }],
  },
).quick

const CHOSEN: Filters = {
  tipo: 'filme',
  genero: 'Drama,Crime',
  'sem-genero': 'Terror',
  nota: '7',
  pais: 'Q155',
  'sem-pais': 'Q30',
}

/** The story's count: fewer titles for each value on. */
const counted = (filters: Filters) =>
  Math.max(0, 1240 - 90 * Object.values(filters).join(',').split(',').length)

export function Filtros({
  television,
  start,
}: {
  television: boolean
  start: FilterNavigation
}) {
  const [level, setLevel] = useState(start)
  const [filters, setFilters] = useState(CHOSEN)
  const [last, setLast] = useState<string>()
  const [size, choose] = useState(DEFAULT_POSTER_SIZE)
  const { height } = useWindowDimensions()
  return (
    <View style={{ height }}>
      <FilterScreen
        groups={GROUPS}
        quick={QUICK}
        draft={{ filters, found: [], last }}
        facet={level.level === 'facet' ? level.facet : undefined}
        television={television}
        total={counted(filters)}
        context={{}}
        posters={{ room: television ? 'middle' : 'phone', size, choose }}
        change={setFilters}
        open={(facet, from) => {
          setLast(from)
          setLevel(openFacet(level, facet))
        }}
        back={() => setLevel(back(level))}
        apply={() => setLevel(back(back(level)))}
        find={() =>
          Promise.resolve([
            { value: 'nm0000233', label: 'Fernanda Montenegro' },
          ])
        }
      />
    </View>
  )
}
