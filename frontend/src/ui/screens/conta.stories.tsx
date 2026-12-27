import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { myTasteSearch } from '#/content/owner'
import { MyTastePage } from '../my-taste-page'
import { ACCOUNT } from './my-taste.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/meu-gosto/conta`, Conta (#1419): Bruno's name, his Perfil's switch,
// his browsers' Avisos, who keeps him and Excluir minha conta.

export default {
  title: 'Screens/Conta',
  component: MyTastePage,
  ...onScreen('/meu-gosto/conta'),
  args: {
    person: STORY_OWNER.person,
    part: 'conta',
    search: myTasteSearch({}),
    data: ACCOUNT,
  },
} satisfies Meta<typeof MyTastePage>

export const Web: StoryObj<typeof MyTastePage> = {}

/** Two browsers of his, one with a kind of Aviso off (#3834). */
export const Avisos: StoryObj<typeof MyTastePage> = {
  args: {
    data: {
      ...ACCOUNT,
      push: {
        ready: true,
        kinds: [
          'reminder',
          'invite',
          'arrival',
          'newcomer',
          'release',
          'episode',
        ],
        devices: [
          {
            endpoint: 'https://push.example/celular',
            device: 'Chrome no Android',
            createdOn: '2026-11-02',
            kinds: null,
          },
          {
            endpoint: 'https://push.example/computador',
            device: 'Edge no Windows',
            createdOn: '2026-11-14',
            kinds: ['reminder', 'invite', 'arrival', 'newcomer'],
          },
        ],
      },
    },
  },
  play: async ({ canvas }) => {
    const kinds = await canvas.findAllByRole('checkbox', {
      name: 'Filme da lista estreou nos cinemas ou saiu em digital',
    })
    await expect(
      kinds.map((kind) => kind.getAttribute('aria-checked')),
    ).toEqual(['true', 'false'])
  },
}
