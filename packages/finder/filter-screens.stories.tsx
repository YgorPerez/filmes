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
 * and goes around the cycle (#2941), and Voltar comes back with the choice
 * among Gênero's chips, though it is past the first ones. */
async function twoLevels({ canvas, userEvent }: Play) {
  canvas.getByText('2 escolhidos · 1 excluído')
  await userEvent.click(canvas.getByText('Ver todos os 16 ›'))
  const thriller = (state: string) => canvas.getByLabelText('Suspense' + state)
  await userEvent.click(thriller(''))
  await userEvent.click(thriller(', incluído'))
  await userEvent.click(thriller(', excluído'))
  await userEvent.click(thriller(''))
  await userEvent.click(canvas.getByText('Voltar'))
  thriller(', incluído')
  canvas.getByText('3 escolhidos · 1 excluído')
}

/** Two genres and a decade, three taps from opening Filtros, and each open
 * facet counts its own (#2969). Rápidos has none of them (#3131). */
async function threeTaps({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByLabelText('Fantasia'))
  await userEvent.click(canvas.getByLabelText('Aventura'))
  await userEvent.click(canvas.getByLabelText('anos 90'))
  canvas.getByText('4 escolhidos · 1 excluído')
  canvas.getByText('1 escolhido')
  canvas.getByText('Nota 7+ ›')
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

/** Tipo takes the three taps of any value (#3172). */
export const PhoneKind = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByText('Tipo'))
    canvas.getByLabelText('Filmes, incluído')
    await userEvent.click(canvas.getByLabelText('Filmes, incluído'))
    await userEvent.click(canvas.getByLabelText('Filmes, excluído'))
    canvas.getByLabelText('Filmes')
  },
}

/** Já vi is written out over the draft, and a second tap on a Nota means
 * below it (#3173). */
async function seenAndBelow({ canvas, userEvent }: Play) {
  canvas.getByLabelText('Tanto faz, Já vi, ligado')
  await userEvent.click(canvas.getByLabelText('Não vi, Já vi'))
  canvas.getByLabelText('Não vi, Já vi, ligado')
  await userEvent.click(canvas.getByText('Nota 7+ ›'))
  await userEvent.click(canvas.getByLabelText('7 ou mais, incluído'))
  canvas.getByLabelText('7 ou mais, excluído')
}

/** Years and decades are one set, "Ano" (#3175). */
export const PhoneYear = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('Ano')
    await userEvent.click(canvas.getByLabelText('Este ano'))
    await userEvent.click(canvas.getByLabelText('anos 90'))
    await userEvent.click(canvas.getByLabelText('Ano passado'))
    await userEvent.click(canvas.getByLabelText('Ano passado, incluído'))
    canvas.getByLabelText('Este ano, incluído')
    canvas.getByLabelText('anos 90, incluído')
    canvas.getByLabelText('Ano passado, excluído')
  },
}

export const PhoneSeenAndBelow = {
  ...phone,
  render: () => <Filtros television={false} start={FACETS} />,
  play: seenAndBelow,
}

export const TVSeenAndBelow = {
  ...tv,
  render: () => <Filtros television start={FACETS} />,
  play: seenAndBelow,
}

export const TV = {
  ...tv,
  render: () => <Filtros television start={FACETS} />,
}
