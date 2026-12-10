// "Instalar o app" (#1302): the sheet with the steps of each phone, and
// the way out of another app's browser first.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { INSTALL_APP as COPY } from './install-app.copy'
import { InstallSheet } from './install-sheet'

const meta = {
  parameters: { axe: true, tapTargets: true },
  component: InstallSheet,
  args: {
    path: 'ios',
    href: 'https://cinema.temestudo.cloud/',
    open: true,
    onClose: fn(),
  },
  decorators: [light],
} satisfies Meta<typeof InstallSheet>

export default meta

type Story = StoryObj<typeof meta>

const sheet = () =>
  within(document.body).getByRole('dialog', { name: COPY.sheet.title })

/** iPhone and iPad: Compartilhar, Adicionar à Tela de Início, Adicionar. */
export const Iphone: Story = {
  play: async () => {
    const steps = within(sheet()).getAllByRole('listitem')
    await expect(steps).toHaveLength(3)
    await expect(steps[0]).toHaveTextContent(COPY.steps.share.title)
    await expect(steps[1]).toHaveTextContent(COPY.steps.addToHome.title)
  },
}

export const IphoneDark: Story = { decorators: [dark] }

/** Android with no prompt from the browser: where it is in the menu. */
export const AndroidMenu: Story = {
  args: { path: 'android-menu' },
  play: async () => {
    await expect(sheet()).toHaveTextContent(COPY.steps.androidInstall.title)
  },
}

/** Inside Instagram on Android: open the page in the browser first. */
export const InAppAndroid: Story = {
  args: { path: 'in-app-android' },
  play: async () => {
    const open = within(sheet()).getByRole('link', {
      name: COPY.openInBrowser,
    })
    await expect(open.getAttribute('href')).toBe(
      'intent://cinema.temestudo.cloud/#Intent;scheme=https;end',
    )
  },
}

/** Inside WhatsApp on the iPhone: the link to paste in Safari. */
export const InAppIphone: Story = {
  args: { path: 'in-app-ios' },
  play: async () => {
    await expect(
      within(sheet()).getByRole('button', { name: COPY.copyLink }),
    ).toBeVisible()
  },
}
