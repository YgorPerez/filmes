import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import {
  ANIME_GROUPS,
  FILTER_GROUPS,
  FILTER_NAMES,
  MANY_ON,
  findSample,
  readSampleTags,
} from '../../frontend/src/ui/ds/filter-samples.fixture'
import type { Filters, Group } from './discovery'
import { excludesAny } from './filter-layout'
import { back, openFacet, type FilterNavigation } from './filter-navigation'
import type { FindOptions } from './filter-page'
import { FilterScreen } from './filter-screens'
import { DEFAULT_POSTER_SIZE } from './poster-size'

// Filtros for the stories (#2770, #2723, #3177): Screens/Filtros (the first
// screen) and Screens/Faceta (one page), over the filters the site's stories
// show, so the clients compare. In the app each is a route of its own; here
// the story holds the level, and Voltar (the remote's Back on the TV) goes
// up one. The count is the story's.

/** The Casa's others, for Assistir com. */
const OTHERS: Group = {
  key: 'grupo',
  title: 'Assistir com',
  options: ['Bruno', 'Clara', 'Iara'].map((label) => ({ value: label, label })),
}
const WITH_ANIME = [OTHERS, ...ANIME_GROUPS]
const GROUPS = [OTHERS, ...FILTER_GROUPS]

/** Alone, with something on in every line and row. */
export const MANY: Filters = MANY_ON
/** With someone, which leaves Já vi's place to the switch. */
export const TOGETHER: Filters = { grupo: 'Iara', genero: 'Drama' }

/** The story's count: fewer titles for each value on. */
const counted = (filters: Filters) =>
  Math.max(0, 1240 - 40 * Object.values(filters).join(',').split(',').length)

export function Filtros({
  television,
  start,
  filters: opened = {},
  find = findSample,
  anime,
}: {
  television: boolean
  start: FilterNavigation
  filters?: Filters
  find?: FindOptions
  anime?: boolean
}) {
  const [level, setLevel] = useState(start)
  const [filters, setFilters] = useState(opened)
  const [last, setLast] = useState<string>()
  const [size, choose] = useState(DEFAULT_POSTER_SIZE)
  const { height } = useWindowDimensions()
  return (
    <View style={{ height }}>
      <FilterScreen
        groups={anime ? WITH_ANIME : GROUPS}
        opened={opened}
        draft={{ filters, found: FILTER_NAMES, last }}
        facet={level.level === 'facet' ? level.facet : undefined}
        television={television}
        total={counted(filters)}
        upTo={!!filters.servico}
        explain={!excludesAny(filters)}
        posters={{ room: television ? 'middle' : 'phone', size, choose }}
        change={setFilters}
        open={(facet, from) => {
          setLast(from)
          setLevel(openFacet(level, facet))
        }}
        back={() => setLevel(back(level))}
        apply={() => setLevel(back(back(level)))}
        find={find}
        readTags={readSampleTags}
      />
    </View>
  )
}
