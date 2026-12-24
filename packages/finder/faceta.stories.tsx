import type { FilterNavigation } from './filter-navigation'
import { Filtros, MANY } from './story-filters'
import { framed, phone, tv } from './story-rooms'

// One page of Filtros on the phone and the TV (#2770, #3177, path
// `/explorar/filtros/$faceta`): a filter with every value, or the filters of
// a row, a heading each. Voltar goes up to Screens/Filtros.

export default {
  title: 'Screens/Faceta',
  decorators: [framed],
  // The screen fills the room, its foot at its bottom.
  parameters: { layout: 'fullscreen' },
}

const GENRES: FilterNavigation = { level: 'facet', facet: 'genero' }

export const Phone = {
  ...phone,
  render: () => <Filtros television={false} start={GENRES} filters={MANY} />,
}

const AWARDS: FilterNavigation = { level: 'facet', facet: 'premio' }
const PEOPLE: FilterNavigation = { level: 'facet', facet: 'com' }
const SERVICES: FilterNavigation = { level: 'facet', facet: 'servico' }

const TAGS: FilterNavigation = { level: 'facet', facet: 'tag' }

/** The rest of a group comes under what it shows (#3371). */
const moreTags =
  (button: string) =>
  async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByLabelText(button))
    await userEvent.click(await canvas.findByLabelText('psicologia'))
    await canvas.findByLabelText('psicologia, incluído')
  }

/** Every tag in its group, the most used first. */
export const PhoneTags = {
  ...phone,
  render: () => <Filtros television={false} start={TAGS} />,
}
export const PhoneMoreTags = {
  ...PhoneTags,
  play: moreTags('Ver mais 7, Temas'),
}
export const TVTags = {
  ...tv,
  render: () => <Filtros television start={TAGS} />,
}
export const TVMoreTags = {
  ...TVTags,
  play: moreTags('Ver mais 10, Temas'),
}

/** A row's filters, each under its heading. */
export const PhoneAwards = {
  ...phone,
  render: () => <Filtros television={false} start={AWARDS} filters={MANY} />,
}

/** One search over people, sagas, composers and studios. */
export const PhonePeople = {
  ...phone,
  render: () => <Filtros television={false} start={PEOPLE} filters={MANY} />,
}

/** With a service on, its offers under it. */
export const PhoneServices = {
  ...phone,
  render: () => <Filtros television={false} start={SERVICES} filters={MANY} />,
}

export const TVAwards = {
  ...tv,
  render: () => <Filtros television start={AWARDS} filters={MANY} />,
}

/** Nothing listed: the remote starts on the field. */
export const TVPeople = {
  ...tv,
  render: () => <Filtros television start={PEOPLE} />,
}

const ORDER: FilterNavigation = { level: 'facet', facet: 'ordem' }

type Play = {
  canvas: {
    getByLabelText: (text: string) => HTMLElement
    findByLabelText: (text: string) => Promise<HTMLElement>
  }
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
  render: () => <Filtros television start={GENRES} filters={MANY} />,
}
