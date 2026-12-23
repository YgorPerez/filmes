import type { SessionRow } from '@filmes/finder/session-list'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'
import { SessionList } from '../session-list'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/sessoes`, Bruno's Sessões (#2981): tonight's open one, two still to tell and the told ones, under the Hoje tab. A
// film with no poster stands by its title.

const YOU = { person: 'bruno', name: 'Você' }
const IARA = { person: 'iara', name: 'Iara' }
const TEO = { person: 'teo', name: 'Teo' }

const FAROL = { id: 'tt9000101', title: 'O Farol de Areia', poster: farol }
const MILAGRES = {
  id: 'tt9000601',
  title: 'Milagres de Domingo',
  poster: milagres,
}
const CAIS = { id: 'tt9000301', title: 'Cais' }

const ROWS: SessionRow[] = [
  {
    id: '2026-11-20-iara',
    date: '2026-11-20',
    when: 'Hoje',
    people: [YOU, IARA],
    films: [FAROL, CAIS, { ...MILAGRES, progress: 0.4 }],
    more: 2,
    state: 'open',
  },
  {
    id: '2026-11-17-iara',
    date: '2026-11-17',
    when: 'Terça',
    people: [YOU, IARA, TEO, { person: 'rosa', name: 'Rosa Maria' }],
    films: [MILAGRES, FAROL, CAIS],
    household: 'Casa do Bruno',
    state: 'to-tell',
  },
  {
    id: '2026-11-15-teo',
    date: '2026-11-15',
    when: 'Domingo',
    people: [YOU, TEO],
    films: [CAIS],
    chosen: true,
    state: 'to-tell',
  },
  {
    id: '2026-11-14-iara',
    date: '2026-11-14',
    when: 'Sábado',
    people: [
      { ...YOU, rating: 9 },
      { ...IARA, rating: 6 },
    ],
    films: [FAROL],
    chosen: true,
    state: 'told',
  },
  {
    id: '2026-11-02-casa',
    date: '2026-11-02',
    when: '2 nov',
    people: [
      { ...YOU, rating: 7 },
      { ...IARA, level: 'liked' },
      { ...TEO, rating: 10 },
      { person: 'rosa', name: 'Rosa Maria' },
    ],
    films: [
      {
        id: 'tt9000602',
        title: 'Aquele Querido Mês de Agosto em que Ninguém Voltou para Casa',
        poster: milagres,
      },
    ],
    chosen: true,
    household: 'Casa do Bruno',
    state: 'told',
  },
  {
    id: '2025-12-30-iara',
    date: '2025-12-30',
    when: '30 dez 2025',
    people: [YOU, IARA],
    films: [],
    state: 'told',
  },
]

export default {
  title: 'Screens/Sessoes',
  component: SessionList,
  ...onScreen('/sessoes'),
  args: {
    sessions: ROWS,
    pendingOnly: false,
    viewer: STORY_OWNER.person,
    deleted: false,
  },
} satisfies Meta<typeof SessionList>

type Story = StoryObj<typeof SessionList>

/** Every row leads with a poster or its title, the notice counts the ones to
 * tell, and three Sessões fit a phone's first screen. */
export const Web: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: '2 Sessões para contar' }),
    ).toHaveAttribute('href', '/sessoes?filtro=para-contar')
    const list = within(canvas.getByRole('list', { name: 'Sessões' }))
    const rows = list.getAllByRole('link')
    await expect(rows).toHaveLength(ROWS.length)
    // A phone's window, less the tab bar.
    if (innerWidth < 500)
      await expect(rows[2]!.getBoundingClientRect().bottom).toBeLessThan(
        839 - 64,
      )
  },
}

/** Nothing to tell: no notice. */
export const WebAllTold: Story = {
  args: { sessions: ROWS.filter((row) => row.state === 'told') },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/para contar/u)).toBeNull()
  },
}

/** What the notice opens: a tap goes straight to Contar como foi. */
export const WebToTell: Story = {
  args: {
    sessions: ROWS.filter((row) => row.state === 'to-tell'),
    pendingOnly: true,
  },
  play: async ({ canvas }) => {
    const list = within(canvas.getByRole('list', { name: 'Para contar' }))
    await expect(list.getAllByRole('link')[1]).toHaveAttribute(
      'href',
      '/sessoes/2026-11-15-teo/contar',
    )
  },
}
