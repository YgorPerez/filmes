// Quem já viu? (#543): the films a Presente with few Notas has already
// seen, marked by her on the Link da Sessão. The Cartaz has none (#1509).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { LinkSeenCheck } from './seen-check'
import { SEEN_CHECK } from './seen-check.copy'
import { ROSA, TEO } from './seen-check.fixture'

const meta = {
  component: LinkSeenCheck,
  args: {
    person: TEO,
    link: { sessao: '2026-11-20-teo', chave: 'k'.repeat(43) },
  },
} satisfies Meta<typeof LinkSeenCheck>

export default meta

type Story = StoryObj<typeof meta>

/** She marks her own; a marked film asks her Nota (#1542). */
export const OnTheLink: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(SEEN_CHECK.showOwn(5)))
    // Open, the line says it folds (#1291).
    await expect(canvas.getByText(SEEN_CHECK.hideOwn(5))).toBeVisible()
    await userEvent.click(
      canvas.getByRole('checkbox', { name: /O Farol de Areia/u }),
    )
    // The marked tile leads to its Nota (#1291).
    await expect(
      canvas.getByRole('link', { name: SEEN_CHECK.tileRating(undefined) }),
    ).toBeVisible()
    // The shared Escala de nota, under the grid (#1226).
    await expect(
      canvas.getByRole('group', {
        name: SEEN_CHECK.rating('O Farol de Areia (2012)'),
      }),
    ).toBeVisible()
    // Marked counts once it has its Nota (#1542): "1 marcado · Pronto",
    // stuck to the screen's foot.
    await expect(canvas.getByText(SEEN_CHECK.marked(0))).toBeVisible()
    await userEvent.click(canvas.getByRole('radio', { name: 'Nota 8' }))
    await expect(canvas.getByText(SEEN_CHECK.marked(1))).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: SEEN_CHECK.send }),
    ).toBeVisible()
  },
}

export const Failed: Story = {
  args: { answered: 'erro' },
}

/** After Pronto: only what happened. */
export const LinkAnswered: Story = {
  args: { answered: 'feito', left: 2 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      SEEN_CHECK.done(2),
    )
  },
}

/** Once her Votos are in (#1413): a row of "Se quiser" that opens her
 * grid in place. */
export const LinkRow: Story = {
  args: { row: true },
  render: (args) => (
    <ul>
      <li>
        <LinkSeenCheck {...args} />
      </li>
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(SEEN_CHECK.markOwn(5)))
    await expect(
      canvas.getByRole('checkbox', { name: /O Farol de Areia/u }),
    ).toBeVisible()
  },
}

/** Two films of one saga are one cover (#1491); marked, the whole saga
 * opens under the grid, checked, to uncheck what she didn't see. */
export const BySaga: Story = {
  args: { person: ROSA },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(SEEN_CHECK.showOwn(4)))
    const cover = canvas.getByRole('checkbox', {
      name: SEEN_CHECK.saga('Trilogia do Cais', 4),
    })
    await userEvent.click(cover)
    await expect(
      canvas.getByRole('checkbox', { name: /Cais 3/u }),
    ).toBeChecked()
    await expect(
      canvas.getByRole('checkbox', { name: /Cais 2/u }),
    ).toBeDisabled()
    await expect(canvas.getByText(SEEN_CHECK.marked(3))).toBeVisible()
    await userEvent.click(canvas.getByRole('checkbox', { name: /Cais 3/u }))
    await expect(canvas.getByText(SEEN_CHECK.marked(2))).toBeVisible()
  },
}
