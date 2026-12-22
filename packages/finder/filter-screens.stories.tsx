import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import type { Filters, Group } from './discovery'
import { back, openFacet, type FilterNavigation } from './filter-navigation'
import { FilterScreen } from './filter-screens'
import { framed, phone, tv } from './story-rooms'

// The filters on the phone and the TV (#2770, spec #2709 D7): the facets,
// each with what it has on, and one facet with Incluir/Excluir. In the app
// each is a route of its own; here the story holds the level, and Voltar
// (the remote's Back on the TV) goes up one. The count is the story's.

export default {
  title: 'Screens/Filtros',
  decorators: [framed],
  // The screens fill the room, their foot at its bottom.
  parameters: { layout: 'fullscreen' },
}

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

function Filtros({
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

type Play = {
  canvas: {
    getByText: (text: string) => HTMLElement
    queryByText: (text: string) => HTMLElement | null
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Gênero opens over the facets, a value changes the count live, and
 * Voltar comes back to the facets, the new choice on Gênero's line. */
async function twoLevels({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByText('Gênero'))
  if (!canvas.queryByText('Excluir')) throw new Error('No facet screen')
  await userEvent.click(canvas.getByText('Comédia'))
  if (!canvas.queryByText('Ver 160 títulos'))
    throw new Error('The count did not follow the choice')
  await userEvent.click(canvas.getByText('Voltar'))
  if (!canvas.queryByText('Drama, Crime, Comédia +1'))
    throw new Error('The facets did not show the new choice')
}

const FACETS: FilterNavigation = { level: 'facets' }
const GENRES: FilterNavigation = { level: 'facet', facet: 'genero' }

export const Phone = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
}

export const PhoneFacet = {
  ...phone,
  render: () => <Filtros television={false} start={GENRES} />,
}

export const PhoneTwoLevels = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
  play: twoLevels,
}

export const TV = {
  ...tv,
  render: () => <Filtros television start={FACETS} />,
}

export const TVFacet = {
  ...tv,
  render: () => <Filtros television start={GENRES} />,
}
