import type { Meta, StoryObj } from '@storybook/react-vite'
import { BillboardExample } from '../billboard'
import { onScreen } from './screen.fixture'

// `/exemplo`, "Ver um exemplo" (#1178): a made-up night's Cartaz, written
// in the code, as a visitor reads it from `/entrar`.

export default {
  title: 'Screens/Exemplo',
  component: BillboardExample,
  ...onScreen('/exemplo', 'none'),
  args: { signedIn: false },
} satisfies Meta<typeof BillboardExample>

export const Web: StoryObj<typeof BillboardExample> = {}
