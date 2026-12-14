// The Histórico (#1743): hers on `/historico`, with Editar and Apagar on
// what is hers and the source of an import, and the Perfil's section.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { HistoryScreen, ProfileHistory } from './history'
import { HISTORY } from './history.copy'
import { HISTORY_CARDS } from './history.fixture'
import { dark } from './ds/theme-decorators'

const more = { more: fn(), loading: false, failed: false }

const meta = {
  component: HistoryScreen,
  parameters: { layout: 'fullscreen', tapTargets: true },
  args: {
    history: { items: HISTORY_CARDS, total: 12, more: true },
    more,
  },
} satisfies Meta<typeof HistoryScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Own: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: HISTORY.title }),
    ).toBeVisible()
    await expect(page.getByText(HISTORY.count(12))).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia (2012)' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(page.getByText(HISTORY.source('letterboxd'))).toBeVisible()
    await expect(page.getByText(HISTORY.readOnly('letterboxd'))).toBeVisible()
    await expect(page.getByText(HISTORY.forgotten)).toBeVisible()
    await expect(page.getByText(HISTORY.onlyYou)).toBeVisible()
    // The Spoiler stays folded until asked.
    const spoiler = page.getByText('O barco afunda no final.', {
      selector: 'p',
    })
    await expect(spoiler).not.toBeVisible()
    await userEvent.click(page.getByText(HISTORY.spoiler))
    await expect(spoiler).toBeVisible()
    // Editar opens the watch's form, prefilled.
    const [edit] = page.getAllByText(HISTORY.edit.open)
    await userEvent.click(edit!)
    await expect(page.getByDisplayValue('18/11/2026')).toBeVisible()
    await expect(
      page.getByRole('button', { name: HISTORY.pages.more }),
    ).toBeVisible()
  },
}

export const Edited: Story = { args: { notice: 'editado' } }

export const Refused: Story = { args: { refusal: 'pedido' } }

export const Empty: Story = {
  args: { history: { items: [], total: 0, more: false } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(HISTORY.empty.title),
    ).toBeVisible()
  },
}

export const Unavailable: Story = { args: { history: null } }

export const Dark: Story = { decorators: [dark] }

/** On a Perfil: the same list, read-only, the title opening the watch's
 * page. */
export const OnProfile: Story = {
  render: () => (
    <ProfileHistory
      handle="ana"
      history={{
        items: HISTORY_CARDS.map((card) => ({ ...card, editable: false })),
        total: 4,
        more: false,
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: new RegExp(HISTORY.section.title) }),
    ).toBeVisible()
    await expect(page.queryByText(HISTORY.edit.open)).toBeNull()
    await expect(
      page.getByRole('link', { name: 'Cais 2 (2014)' }),
    ).toHaveAttribute('href', '/u/ana/historico/2026-11-10-1')
  },
}

/** Her own Perfil with the switch off: the line that says so. */
export const OnProfileOff: Story = {
  render: () => (
    <ProfileHistory
      handle="ana"
      history={{ items: [], total: 0, more: false }}
      note={HISTORY.section.off}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(HISTORY.section.off),
    ).toBeVisible()
  },
}
