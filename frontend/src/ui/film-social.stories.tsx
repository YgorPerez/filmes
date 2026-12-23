import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { FilmSocial, FriendsWatched } from './film-social'
import { listsWith } from './screens/title-samples.fixture'

// Who else met the title (#2974): Amigos que viram, the Listas with it and
// whose Favoritos it is in.

const iara = { handle: 'iara', name: 'Iara' }
const caio = { handle: 'caio', name: 'Caio' }

const meta = {
  title: 'Title page/Social',
  component: FriendsWatched,
  decorators: [dark],
  args: {
    kind: 'film',
    friends: {
      film: 'tt9000101',
      average: 8.5,
      friends: [
        {
          person: iara,
          entry: {
            id: 'e1',
            target: 'tt9000101',
            watched: '2026-11-08',
            rating: 9,
            rewatched: true,
            writeup: 'A luz apaga na hora certa.',
            spoiler: false,
          },
        },
        {
          person: caio,
          entry: {
            id: 'e2',
            target: 'tt9000101',
            watched: null,
            rating: null,
            rewatched: false,
            writeup: 'O faroleiro nunca existiu.',
            spoiler: true,
          },
        },
      ],
    },
  },
} satisfies Meta<typeof FriendsWatched>
export default meta
type Story = StoryObj<typeof meta>

export const Friends: Story = {}

export const ListsAndFavorites: Story = {
  render: () => (
    <FilmSocial
      social={{
        lists: listsWith('tt9000101', 'O Farol de Areia', 'film'),
        favorites: {
          film: 'tt9000101',
          total: 2,
          friends: [iara],
          everyone: [iara, caio],
        },
      }}
    />
  ),
}
