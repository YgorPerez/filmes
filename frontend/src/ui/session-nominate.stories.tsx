// The Cartaz's Indicar sheet (#935): the search as the Dono types, a film
// that goes in, one the engine refuses, and the films the check marks
// before anyone taps (#1077).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import type { NominateAnswer } from '#/content/gallery-nominate'
import { SEARCH_ANSWER } from './search-results.fixture'
import { NominateSheet } from './session-nominate'

const meta = {
  component: NominateSheet,
  args: {
    session: '2026-11-20-iara',
    onClose: fn(),
    onDone: fn(),
    search: async () => SEARCH_ANSWER,
    send: async (): Promise<NominateAnswer> => ({ nominated: 'entrou' }),
    check: async (
      _films: readonly string[],
    ): Promise<Record<string, string>> => ({}),
  },
} satisfies Meta<typeof NominateSheet>

export default meta

type Story = StoryObj<typeof meta>

export const Nominated: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    const sheet = page.getByRole('dialog', { name: 'Indicar um filme' })
    await expect(sheet).toBeVisible()
    await userEvent.type(page.getByRole('searchbox'), 'fronteira')
    await userEvent.click(
      await page.findByRole('button', { name: 'Indicar Fronteira' }),
    )
    await expect(args.onDone).toHaveBeenCalledWith(
      'Fronteira entrou na Sessão.',
    )
  },
}

export const Refused: Story = {
  args: {
    send: async () => ({ refused: 'Fronteira: Veto de Iara a guerra' }),
  },
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.type(page.getByRole('searchbox'), 'fronteira')
    await userEvent.click(
      await page.findByRole('button', { name: 'Indicar Fronteira' }),
    )
    await expect(
      await page.findByText(
        'Não deu para indicar Fronteira: Veto de Iara a guerra.',
      ),
    ).toBeVisible()
    await expect(args.onDone).not.toHaveBeenCalled()
  },
}

/** The check marks a film of the search: why, and its Indicar is off. */
export const Marked: Story = {
  args: {
    check: async (films) =>
      Object.fromEntries(
        films.slice(0, 1).map((id) => [id, 'Veto de Simigu a animação']),
      ),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.type(page.getByRole('searchbox'), 'fronteira')
    await expect(
      await page.findByText('Não entra: Veto de Simigu a animação'),
    ).toBeVisible()
  },
}
