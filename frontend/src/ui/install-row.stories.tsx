// "Instalar o app" (#1302): its row in Você, last of "Conta e aparelhos".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { LinkList } from './ds/link-list'
import { dark, light } from './ds/theme-decorators'
import { INSTALL_APP as COPY } from './install-app.copy'
import { InstallRowButton } from './install-row'
import { TAB_LANDINGS } from './tab-landings.copy'

const { you } = TAB_LANDINGS

const meta = {
  parameters: { axe: true, tapTargets: true },
  component: InstallRowButton,
  args: { onInstall: fn() },
  decorators: [light],
  render: (args) => (
    <LinkList
      title={you.settings}
      items={[{ href: '/meu-gosto?aba=conta#avisos', ...you.notifications }]}
    >
      <InstallRowButton {...args} />
    </LinkList>
  ),
} satisfies Meta<typeof InstallRowButton>

export default meta

type Story = StoryObj<typeof meta>

export const Row: Story = {
  play: async ({ args, canvasElement }) => {
    const list = within(canvasElement).getByRole('list', {
      name: you.settings,
    })
    await userEvent.click(
      within(list).getByRole('button', { name: new RegExp(COPY.action) }),
    )
    await expect(args.onInstall).toHaveBeenCalledOnce()
  },
}

export const RowDark: Story = { decorators: [dark] }
