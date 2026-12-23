import type { FilterNavigation } from './filter-navigation'
import { Filtros } from './story-filters'
import { framed, phone, tv } from './story-rooms'

// One facet of the filters on the phone and the TV (#2770, #2723, path
// `/explorar/filtros/$faceta`): Gênero, what is on or left out
// marked, and the count at the foot. Voltar goes up to Screens/Filtros.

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

const ORDER: FilterNavigation = { level: 'facet', facet: 'ordem' }

type Play = {
  canvas: { getByLabelText: (text: string) => HTMLElement }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Ordenar e exibir (#2942): one order on, and under it the size of the
 * posters, which starts at three to a line. */
export const PhoneOrder = {
  ...phone,
  render: () => <Filtros television={false} start={ORDER} />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByLabelText('Mais novos'))
    canvas.getByLabelText('Mais novos, incluído')
    canvas.getByLabelText('3, Pôsteres por linha, ligado')
    await userEvent.click(canvas.getByLabelText('4, Pôsteres por linha'))
    canvas.getByLabelText('4, Pôsteres por linha, ligado')
  },
}

export const TVOrder = {
  ...tv,
  render: () => <Filtros television start={ORDER} />,
}

export const TV = {
  ...tv,
  render: () => <Filtros television start={GENRES} />,
}
