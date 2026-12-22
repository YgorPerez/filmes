import type { Meta, StoryObj } from '@storybook/react-vite'
import { myTasteSearch } from '#/content/owner'
import { MyTastePage } from '../my-taste-page'
import { TASTE } from './my-taste.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/meu-gosto`, Meu gosto's Gosto tab (#926, #1419): Bruno's glance,
// Favoritos, Notas and taste, under the Você tab.

export default {
  title: 'Screens/MeuGosto',
  component: MyTastePage,
  ...onScreen('/meu-gosto'),
  args: {
    person: STORY_OWNER.person,
    part: 'gosto',
    search: myTasteSearch({}),
    data: TASTE,
  },
} satisfies Meta<typeof MyTastePage>

export const Web: StoryObj<typeof MyTastePage> = {}
