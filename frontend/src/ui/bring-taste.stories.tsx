// "Traga o gosto de <nome>" (#1538): the whole block for a Pessoa with no
// Nota and no import, the Dono's own in the first person, and the one
// discreet line once she has a Nota or an import.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { BringTaste } from './bring-taste'

const meta = {
  component: BringTaste,
  args: { person: 'joao', name: 'João', self: false, open: true },
} satisfies Meta<typeof BringTaste>

export default meta

type Story = StoryObj<typeof meta>

/** João, created by the Dono, with nothing yet: every source, each to
 * his import page. */
export const ForAPessoa: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Traga o gosto de João' }),
    ).toBeVisible()
    const sources = within(page.getByRole('list', { name: 'De onde trazer' }))
    await expect(sources.getAllByRole('link')).toHaveLength(7)
    await expect(
      sources.getByRole('link', { name: /Letterboxd/ }),
    ).toHaveAttribute('href', '/pessoas/joao/importar?fonte=letterboxd')
  },
}

/** The Dono's own: "Traga o seu gosto". */
export const Own: Story = {
  args: { person: 'iara', name: 'Iara', self: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', { name: 'Traga o seu gosto' }),
    ).toBeVisible()
  },
}

/** She has a Nota or an import: one line. */
export const Line: Story = {
  args: { open: false },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('heading')).toBeNull()
    await expect(page.getByRole('link', { name: 'Importar' })).toHaveAttribute(
      'href',
      '/pessoas/joao/importar',
    )
  },
}
