import type { Meta, StoryObj } from '@storybook/react-vite'
import { NameScreen } from '../name-screen'
import { onScreen } from './screen.fixture'
import { NAME_COVERS, NAME_PAGE } from './title-samples.fixture'

// `/nome/$id`, a director's, actor's or writer's page (#474): who she is,
// from TMDB, and her films by role, with Bruno's Já vi on each.

export default {
  title: 'Screens/Nome',
  component: NameScreen,
  ...onScreen('/nome/Q9000001'),
  args: { page: NAME_PAGE, covers: NAME_COVERS },
} satisfies Meta<typeof NameScreen>

export const Web: StoryObj<typeof NameScreen> = {}
