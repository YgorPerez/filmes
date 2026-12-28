import { CYCLE_WORDS } from './filter-cycle'
import { FILTER_LAYOUT_WORDS } from './filter-layout'
import type { FilterNavigation } from './filter-navigation'
import { Filtros, MANY, TOGETHER } from './story-filters'
import { framed, framedNarrowLargeText, phone, tv } from './story-rooms'

// Filtros on the phone and the TV (#3177, D23 of #3166): the main filters,
// one line of chips each, and the five rows of Mais filtros. One page alone
// is Screens/Faceta (`faceta.stories.tsx`).

export default {
  title: 'Screens/Filtros',
  decorators: [framed],
  // The screens fill the room, their foot at its bottom.
  parameters: { layout: 'fullscreen' },
}

type Play = {
  canvasElement: HTMLElement
  canvas: {
    getByText: (text: string | RegExp) => HTMLElement
    getByLabelText: (text: string | RegExp) => HTMLElement
    findByLabelText: (text: string | RegExp) => Promise<HTMLElement>
    getByPlaceholderText: (text: string) => HTMLElement
    queryByText: (text: string) => HTMLElement | null
    getAllByRole: (role: string) => HTMLElement[]
  }
  userEvent: {
    click: (element: HTMLElement) => Promise<void>
    keyboard: (keys: string) => Promise<void>
    type: (element: HTMLElement, text: string) => Promise<void>
  }
}

function same(got: unknown, wanted: unknown) {
  const [a, b] = [got, wanted].map((each) => JSON.stringify(each))
  if (a !== b) throw new Error(`${a}, not ${b}`)
}

const headings = ({ canvas }: Play) =>
  canvas.getAllByRole('heading').map((each) => each.textContent)

/** The site's order, rows and words, and nothing to clear. */
async function nothingOn(play: Play) {
  const { canvas } = play
  same(headings(play), [
    'Filtros',
    'Assistir com',
    'Tipo',
    'Já vi',
    'Gênero',
    'Clima',
    'Nota do IMDb',
    'Ano',
    'Onde assistir',
    'Mais filtros',
  ])
  for (const row of [
    'Prêmios e listas',
    'País e idioma',
    'Pessoas, saga e estúdio',
    'Tags',
    'Votos e classificação',
  ])
    canvas.getByLabelText(row)
  canvas.getByLabelText('Tanto faz, Já vi, ligado')
  same(
    canvas.getByText('Limpar').parentElement?.getAttribute('aria-disabled'),
    'true',
  )
}

/** The three taps, and no chip changes place as she takes them. */
async function threeTaps({ canvas, userEvent }: Play) {
  const drama = (state: string) => canvas.getByLabelText('Drama' + state)
  const { left, top } = drama('').getBoundingClientRect()
  await userEvent.click(drama(''))
  await userEvent.click(drama(', incluído'))
  const now = drama(', excluído').getBoundingClientRect()
  same([now.left, now.top], [left, top])
  // She knows how: the foot stops saying it.
  if (canvas.queryByText(CYCLE_WORDS.hint))
    throw new Error('The rule of the taps is still there')
  await userEvent.click(drama(', excluído'))
  drama('')
  await userEvent.click(canvas.getByLabelText('Não vi, Já vi'))
  canvas.getByLabelText('Não vi, Já vi, ligado')
}

/** A line's page and a row's, each a level under the first screen: what she
 * chooses there is said on it, in its place. */
async function oneLevelAtATime({ canvas, userEvent }: Play) {
  const { showAllOf } = FILTER_LAYOUT_WORDS
  await userEvent.click(canvas.getByLabelText(showAllOf('Gênero')))
  await userEvent.click(canvas.getByLabelText('Esporte'))
  await userEvent.click(canvas.getByLabelText('Voltar'))
  canvas.getByText('Esporte')
  await userEvent.click(canvas.getByLabelText('Pessoas, saga e estúdio'))
  await userEvent.type(
    canvas.getByPlaceholderText('Buscar pessoa, saga ou estúdio'),
    'fernanda t',
  )
  await userEvent.click(await canvas.findByLabelText('Fernanda Torres'))
  await userEvent.click(canvas.getByLabelText('Voltar'))
  canvas.getByLabelText('Pessoas, saga e estúdio, Fernanda Torres')
}

/** What is on is in view as it opens, each row says its own, and Limpar
 * takes it all off but Tipo. */
async function manyOn({ canvas, userEvent }: Play) {
  const seen = canvas.getByLabelText('Faroeste, incluído')
  if (seen.getBoundingClientRect().right > innerWidth)
    throw new Error('Faroeste is out of sight')
  canvas.getByLabelText(
    'Prêmios e listas, Palma de Ouro, Top 250, sem Criterion',
  )
  await userEvent.click(canvas.getByText('Limpar'))
  canvas.getByLabelText('Prêmios e listas')
  canvas.getByLabelText('Filmes, incluído')
}

/** With someone, Assistir com comes first and the switch takes Já vi's
 * place. */
async function together(play: Play) {
  const { canvas, userEvent } = play
  same(headings(play).slice(0, 4), ['Filtros', 'Assistir com', 'Tipo', 'Já vi'])
  await userEvent.click(canvas.getByLabelText('Só o que ninguém viu, incluído'))
  canvas.getByLabelText('Só o que ninguém viu')
}

const FIRST: FilterNavigation = { level: 'facets' }
const story = (
  television: boolean,
  filters?: Parameters<typeof Filtros>[0]['filters'],
) => ({
  ...(television ? tv : phone),
  render: () => (
    <Filtros television={television} start={FIRST} filters={filters} />
  ),
})

export const Phone = { ...story(false), play: nothingOn }
export const PhoneThreeTaps = { ...story(false), play: threeTaps }
export const PhoneOneLevelAtATime = { ...story(false), play: oneLevelAtATime }
export const PhoneManyOn = { ...story(false, MANY) }
export const PhoneClear = { ...story(false, MANY), play: manyOn }
export const PhoneTogether = { ...story(false, TOGETHER), play: together }
export const PhoneNarrowLargeText = {
  ...story(false, MANY),
  decorators: [framedNarrowLargeText],
}

export const TV = { ...story(true), play: nothingOn }
export const TVManyOn = { ...story(true, MANY) }
export const TVTogether = { ...story(true, TOGETHER), play: together }
/** Ver todos ends the line, where the remote walks to it. */
export const TVShowAll = {
  ...story(true),
  play: async ({ canvas, userEvent }: Play) => {
    const { showAllOf } = FILTER_LAYOUT_WORDS
    await userEvent.click(canvas.getByLabelText(showAllOf('Gênero')))
    canvas.getByLabelText('Esporte')
  },
}

const animeFilters = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => <Filtros television={television} start={FIRST} anime />,
  play: async ({ canvas, userEvent }: Play) => {
    const press = async (label: string) => {
      const chip = canvas.getByLabelText(label)
      if (!television) return userEvent.click(chip)
      chip.focus()
      await userEvent.keyboard('{Enter}')
    }
    await press('Origem e tags de anime')
    canvas.getByLabelText('Buscar obra, público ou tag')
    for (const label of ['Mangá', 'Seinen', 'amadurecimento']) {
      await press(label)
      await press(label + ', incluído')
      await press(label + ', excluído')
      await press(label)
    }
    await press('amadurecimento, incluído')
    canvas.getByLabelText('amadurecimento, excluído')
  },
})

export const AnimePhone = animeFilters(false)
export const AnimeTV = animeFilters(true)
