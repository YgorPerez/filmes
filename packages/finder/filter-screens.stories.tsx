import { Filtros } from './story-filters'
import type { FilterNavigation } from './filter-navigation'
import { framed, phone, tv } from './story-rooms'

// The filters on the phone and the TV (#2770, spec #2709 D7): the facets,
// each with what it has on, and Gênero opened from them and back. One
// facet alone is Screens/Faceta (`faceta.stories.tsx`).

export default {
  title: 'Screens/Filtros',
  decorators: [framed],
  // The screens fill the room, their foot at its bottom.
  parameters: { layout: 'fullscreen' },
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

export const Phone = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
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
