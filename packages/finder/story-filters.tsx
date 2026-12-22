import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import type { Filters, Group } from './discovery'
import { back, openFacet, type FilterNavigation } from './filter-navigation'
import { FilterScreen } from './filter-screens'

// The filters' two screens for the stories (#2770, #2723): Screens/Filtros
// (the facets) and Screens/Faceta (one facet), with the Galeria's facets
// and some of them on. In the app each is a route of its own; here the
// story holds the level, and Voltar (the remote's Back on the TV) goes up
// one. The count is the story's.

const GROUPS: Group[] = [
  {
    key: 'tipo',
    title: 'Tipo',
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
    key: 'nota',
    title: 'Nota mínima',
    options: ['6', '7', '8'].map((n) => ({ value: n, label: `${n} ou mais` })),
  },
  {
    key: 'decada',
    title: 'Década',
    options: ['1970', '1980', '1990', '2000', '2010', '2020'].map((d) => ({
      value: d,
      label: `Anos ${d.slice(2)}`,
    })),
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
  { key: 'pessoa', title: 'Pessoas', lookup: true, options: [] },
]

const CHOSEN: Filters = {
  tipo: 'filme',
  genero: 'Drama,Crime',
  'sem-genero': 'Terror',
  nota: '7',
}

/** The story's count: fewer titles for each value on. */
const counted = (filters: Filters) =>
  Math.max(0, 1240 - 180 * Object.values(filters).join(',').split(',').length)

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
  const { height } = useWindowDimensions()
  return (
    <View style={{ height }}>
      <FilterScreen
        groups={GROUPS}
        draft={{ filters, found: [], last }}
        facet={level.level === 'facet' ? level.facet : undefined}
        television={television}
        total={counted(filters)}
        context={{}}
        change={setFilters}
        open={(facet) => {
          setLast(facet)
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
