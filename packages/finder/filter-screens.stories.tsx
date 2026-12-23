import { Filtros } from './story-filters'
import type { FilterNavigation } from './filter-navigation'
import { framed, phone, tv } from './story-rooms'

// The filters on the phone and the TV (#2770, spec #2709 D7): Rápidos, the
// main facets open as chips and the others under Mais filtros (#2969), and
// Gênero opened from them and back. One
// facet alone is Screens/Faceta (`faceta.stories.tsx`).

export default {
  title: 'Screens/Filtros',
  decorators: [framed],
  // The screens fill the room, their foot at its bottom.
  parameters: { layout: 'fullscreen' },
}

type Play = {
  canvas: {
    getByText: (text: string | RegExp) => HTMLElement
    getByLabelText: (text: string) => HTMLElement
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Every genre opens over the first screen, a value changes the count live
 * and goes around the cycle (#2941), and Voltar comes back with the choice in
 * Rápidos and among Gênero's chips, though it is past the first ones. */
async function twoLevels({ canvas, userEvent }: Play) {
  canvas.getByText(/^Gênero · 3/)
  await userEvent.click(canvas.getByText('Ver todos os 16 ›'))
  const thriller = (state: string) => canvas.getByLabelText('Suspense' + state)
  await userEvent.click(thriller(''))
  await userEvent.click(thriller(', incluído'))
  await userEvent.click(thriller(', excluído'))
  await userEvent.click(thriller(''))
  await userEvent.click(canvas.getByText('Voltar'))
  thriller(', incluído')
  canvas.getByText(/^Gênero · 4/)
}

/** Two genres and a decade, three taps from opening Filtros, and Rápidos
 * says them (#2969). */
async function threeTaps({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByLabelText('Fantasia'))
  await userEvent.click(canvas.getByLabelText('Aventura'))
  await userEvent.click(canvas.getByLabelText('anos 90'))
  canvas.getByText(/^Gênero · 5/)
  canvas.getByText(/^Década: anos 90/)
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

export const PhoneThreeTaps = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
  play: threeTaps,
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
