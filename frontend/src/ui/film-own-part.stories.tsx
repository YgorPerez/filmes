import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { OwnActions, OwnPart } from './film-own-part'
import { FILM_PAGE } from './screens/title-samples.fixture'

// Her part of the title page (#2974, #2948): what she does with the title in
// its first screen, then the diary, the shortcuts to the sections, and what
// the app knows she did with it.

const meta = {
  title: 'Title page/Own part',
  component: OwnActions,
  decorators: [dark],
  args: {
    page: FILM_PAGE,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
  },
} satisfies Meta<typeof OwnActions>
export default meta
type Story = StoryObj<typeof meta>

export const UnderTheFirstScreen: Story = {
  render: (args) => <OwnPart {...args} />,
}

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
