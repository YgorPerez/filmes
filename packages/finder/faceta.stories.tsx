import type { FilterNavigation } from './filter-navigation'
import { Filtros } from './story-filters'
import { framed, phone, tv } from './story-rooms'

// One facet of the filters on the phone and the TV (#2770, #2723, path
// `/explorar/filtros/$faceta`): Gênero, with Incluir and Excluir, what is
// on marked, and the count at the foot. Voltar goes up to Screens/Filtros.

export default {
  title: 'Screens/Faceta',
  decorators: [framed],
  // The screen fills the room, its foot at its bottom.
  parameters: { layout: 'fullscreen' },
}

const GENRES: FilterNavigation = { level: 'facet', facet: 'genero' }

export const Phone = {
  ...phone,
  render: () => <Filtros television={false} start={GENRES} />,
}

export const TV = {
  ...tv,
  render: () => <Filtros television start={GENRES} />,
}
