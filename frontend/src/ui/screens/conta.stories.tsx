import type { Meta, StoryObj } from '@storybook/react-vite'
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
