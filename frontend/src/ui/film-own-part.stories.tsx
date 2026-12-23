import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { OwnPart } from './film-own-part'
import { FILM_PAGE } from './screens/title-samples.fixture'

// Her part of the title page (#2974): her actions, the shortcuts to the
// sections, and what the app knows she did with the title.

const meta = {
  title: 'Title page/Own part',
  component: OwnPart,
  decorators: [dark],
  args: {
    page: FILM_PAGE,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
    mediaSlot: fn(),
  },
} satisfies Meta<typeof OwnPart>
export default meta
type Story = StoryObj<typeof meta>

export const Page: Story = {}

export const Sheet: Story = { args: { address: undefined } }

/** What the last action did, with its Desfazer. */
export const AfterNaoVi: Story = {
  args: { address: undefined, notice: 'nao-vi' },
}

export const VisitorInASheet: Story = {
  args: {
    page: { ...FILM_PAGE, viewer: null },
    address: undefined,
    visitor: true,
  },
}
