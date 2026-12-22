import type { Meta, StoryObj } from '@storybook/react-vite'
import { myTasteSearch } from '#/content/owner'
import { MyTastePage } from '../my-taste-page'
import { DATA } from './my-taste.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/meu-gosto/dados`, Dados e apps (#1419): the connector, Seus dados with
// its download and the restore.

export default {
  title: 'Screens/Dados',
  component: MyTastePage,
  ...onScreen('/meu-gosto/dados'),
  args: {
    person: STORY_OWNER.person,
    part: 'dados',
    search: myTasteSearch({}),
    data: DATA,
  },
} satisfies Meta<typeof MyTastePage>

export const Web: StoryObj<typeof MyTastePage> = {}
