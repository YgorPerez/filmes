import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { Conversation } from './episode-comments'

const target = 'episode:tt9050703.1.1'
const empty = {
  target,
  admin: false,
  watched: true,
  total: 0,
  page: 1,
  more: false,
  comments: [],
}
const first = {
  id: '2026-11-20-1',
  target,
  author: 'vera',
  name: 'Vera',
  text: 'A estação estava vazia desde a primeira cena.',
  written: '2026-11-20',
  edited: null,
  hearts: 3,
  spoiler: true,
}
const meta = {
  title: 'Title page/Episode comments',
  component: Conversation,
  decorators: [dark],
  args: {
    thread: empty,
    viewer: 'bruno',
    back: '/serie/tt9050703',
    reveal: false,
    open: () => undefined,
    refresh: () => undefined,
  },
} satisfies Meta<typeof Conversation>
export default meta
type Story = StoryObj<typeof meta>

export const Closed: Story = {
  args: { thread: { ...empty, watched: false, total: 12 } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('12 comentários')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Mostrar mesmo assim' }),
    ).toBeVisible()
    await expect(canvas.queryByRole('textbox')).toBeNull()
  },
}

export const Empty: Story = {}

export const Long: Story = {
  args: {
    thread: {
      ...empty,
      total: 2,
      comments: [
        first,
        {
          ...first,
          id: '2026-11-20-2',
          author: 'bruno',
          name: 'Bruno',
          spoiler: false,
          text: 'A plataforma me lembrou a estação de onde eu saía todo dia. '.repeat(
            29,
          ),
        },
      ],
    },
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText(first.text)).not.toBeVisible()
    await userEvent.click(canvas.getByText('Mostrar spoiler'))
    await expect(canvas.getByText(first.text)).toBeVisible()
  },
}

// The blocked author and her contribution to the count are absent in the engine's response.
export const Blocked: Story = {
  args: { thread: { ...empty, total: 1, comments: [first] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('1 comentário')).toBeVisible()
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1)
    await expect(canvas.getByRole('link', { name: 'Vera' })).toBeVisible()
  },
}
