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
    getByLabelText: (text: string) => HTMLElement
    queryByText: (text: string) => HTMLElement | null
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Gênero opens over the facets, a value changes the count live and goes
 * around the cycle (#2941), and
 * Voltar comes back to the facets, the new choice on Gênero's line. */
async function twoLevels({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByText('Gênero'))
  const comedy = (state: string) => canvas.getByLabelText('Comédia' + state)
  await userEvent.click(comedy(''))
  if (!canvas.queryByText('Ver 160 títulos'))
    throw new Error('The count did not follow the choice')
  await userEvent.click(comedy(', incluído'))
  await userEvent.click(comedy(', excluído'))
  await userEvent.click(comedy(''))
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

/** Tipo leads back to Todos (#2918). */
export const PhoneKind = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByText('Tipo'))
    canvas.getByLabelText('Filmes, incluído')
    await userEvent.click(canvas.getByLabelText('Todos'))
    canvas.getByLabelText('Todos, incluído')
  },
}

export const TV = {
  ...tv,
  render: () => <Filtros television start={FACETS} />,
}
