// Quem já viu? (#543): the films a Presente with few Notas has already
// seen, marked on the Session's page or on the Link da Sessão.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { LinkSeenCheck, SeenCheck } from './seen-check'
import { SEEN_CHECK } from './seen-check.copy'
import { IARA, ROSA, TEO } from './seen-check.fixture'

const meta = {
  component: SeenCheck,
  args: { people: [TEO, IARA], action: '/sessoes/2026-11-20-teo/vistos' },
} satisfies Meta<typeof SeenCheck>

export default meta

type Story = StoryObj<typeof meta>

/** The Dono's page: one line over the Cartaz (#1036) that opens to one
 * grid per Presente. */
export const ForEachPresente: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const line = canvas.getByText(SEEN_CHECK.folded(['Teo', 'Iara']))
    await expect(line).toBeVisible()
    for (const box of canvas.getAllByRole('checkbox', { hidden: true }))
      await expect(box).not.toBeVisible()
    await userEvent.click(line)
    // Each Presente's grid folded under her own line.
    await expect(canvas.getByText(SEEN_CHECK.summary('Iara', 3))).toBeVisible()
    for (const box of canvas.getAllByRole('checkbox', { hidden: true }))
      await expect(box).not.toBeVisible()
  },
}

/** The Dono who looks is "Você", first (#1096). */
export const WithTheViewer: Story = {
  args: { viewer: 'iara' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(SEEN_CHECK.folded(['Você', 'Teo'])),
    ).toBeVisible()
  },
}

/** On the link she marks her own; a marked film offers her Nota. */
export const OnTheLink: Story = {
  args: {
    people: [TEO],
    action: '/participar/vistos',
    fields: { sessao: '2026-11-20-teo', chave: 'k'.repeat(43) },
    self: true,
  },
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
    // "1 marcado · Pronto" stuck to the screen's foot.
    await expect(canvas.getByText(SEEN_CHECK.marked(1))).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: SEEN_CHECK.send }),
    ).toBeVisible()
  },
}

export const Failed: Story = {
  args: { people: [TEO], self: true, failed: true },
}

/** The link after Pronto: only what happened. */
export const LinkAnswered: Story = {
  render: () => (
    <LinkSeenCheck
      person={TEO}
      link={{ sessao: '2026-11-20-teo', chave: 'k'.repeat(43) }}
      answered="feito"
      left={2}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      SEEN_CHECK.done(2),
    )
  },
}

/** Once her Votos are in (#1413): a row of "Se quiser" that opens her
 * grid in place. */
export const LinkRow: Story = {
  render: () => (
    <ul>
      <li>
        <LinkSeenCheck
          person={TEO}
          link={{ sessao: '2026-11-20-teo', chave: 'k'.repeat(43) }}
          row
        />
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

/** A Session of Séries de TV (#934): the lines say séries, and the grid
 * has two columns on a phone, each title clamped under its poster. */
export const Shows: Story = {
  args: { kind: 'show' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByText(SEEN_CHECK.folded(['Teo', 'Iara'], 'show')),
    )
    await expect(
      canvas.getByText(SEEN_CHECK.summary('Iara', 3, 'show')),
    ).toBeVisible()
    await expect(canvas.getByText(/toque nas séries/u)).toBeVisible()
  },
}

/** Two films of one saga are one cover (#1491); marked, the whole saga
 * opens under the grid, checked, to uncheck what she didn't see. */
export const BySaga: Story = {
  args: { people: [ROSA] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(SEEN_CHECK.folded(['Rosa'])))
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
