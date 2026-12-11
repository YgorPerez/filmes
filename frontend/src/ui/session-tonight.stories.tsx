// Hoje é este (#398): tonight's film over the Cartaz and on the Link da
// Sessão, suggested, waiting for Votos, or confirmed; with where to watch
// it (#482); over the Cartaz, with the film's ClassInd and compact Ficha
// técnica (#572).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { TONIGHT } from './session-tonight.copy'
import { FULL_DETAILS } from './film-details.fixture'
import { SessionTonight } from './session-tonight'
import { WITH_LOGOS } from './watch-providers.fixture'

const meta = {
  component: SessionTonight,
  args: {
    tonight: {
      film: 'tt9000403',
      title: 'A Volta do Mar',
      reason: 'Porque você e Iara gostam de Rui Tavares',
      confirmed: false,
    },
    waiting: { you: false, others: [] },
    shown: true,
    confirm: { action: '/sessoes/2026-11-20-iara/hoje' },
    ask: '/sessoes/2026-11-20-iara?sugestao=sim',
    feedback: '/sessoes/2026-11-20-iara/contar',
  },
} satisfies Meta<typeof SessionTonight>

export default meta

type Story = StoryObj<typeof meta>

export const Suggested: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('button', { name: 'Confirmar' })).toBeVisible()
    await expect(page.getByText('A Volta do Mar')).toBeVisible()
    // Only the confirmed one has the mark (#1359).
    await expect(page.queryByText('Confirmado')).toBeNull()
  },
}

/** Todos toparam the same film: one card, one Confirmar (#1036); the
 * title, the reason and Confirmar, the Ficha left to its card (#1359). */
export const AllYes: Story = {
  args: { allYes: true, details: FULL_DETAILS },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByText('Ficha técnica')).toBeNull()
    await expect(
      page.getByRole('heading', { name: 'Todos toparam: hoje é este?' }),
    ).toBeVisible()
    await expect(
      page.getAllByRole('button', { name: 'Confirmar' }),
    ).toHaveLength(1)
  },
}

export const Waiting: Story = {
  args: { waiting: { you: true, others: ['Iara', 'Teo'] }, shown: false },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText('Falta o seu Voto e os de Iara e Teo.'),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Sugerir com os Votos de agora' }),
    ).toBeVisible()
    await expect(page.queryByText('A Volta do Mar')).toBeNull()
  },
}

/** Nobody voted yet: no "Sugerir", with nothing to suggest from
 * (#1359). */
export const NoVotes: Story = {
  args: {
    waiting: { you: true, others: ['Iara'] },
    shown: false,
    voted: false,
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Falta o seu Voto e o de Iara.')).toBeVisible()
    await expect(
      page.queryByRole('link', { name: 'Sugerir com os Votos de agora' }),
    ).toBeNull()
  },
}

export const SoFar: Story = {
  args: { waiting: { you: false, others: ['Teo'] } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Com os Votos de agora. Falta o Voto de Teo.',
      ),
    ).toBeVisible()
  },
}

/** A guest on the link: the suggestion, with no Confirmar. */
export const OnTheLink: Story = {
  args: {
    tonight: {
      film: 'tt9000403',
      title: 'A Volta do Mar',
      reason: 'Porque você gosta de Rui Tavares',
      confirmed: false,
    },
    confirm: null,
    ask: null,
    feedback: null,
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Quem abriu a Sessão confirma.'),
    ).toBeVisible()
  },
}

/** Confirmed: "Contar como foi" a button, the next step (#970, #1036). */
export const Confirmed: Story = {
  parameters: { tapTargets: true },
  args: {
    tonight: {
      film: 'tt9000403',
      title: 'A Volta do Mar',
      reason: 'Porque você e Iara gostam de Rui Tavares',
      confirmed: true,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // More than the suggestion without its "?" (#1359).
    const mark = page.getByText('Confirmado')
    await expect(mark).toBeVisible()
    // Plain text, never framed like a button (#1649): no border width (the
    // reset gives every element a solid style of width 0) and no fill.
    await expect(getComputedStyle(mark).borderTopWidth).toBe('0px')
    // A fill has an alpha above 0; the transparent default ends in ", 0)".
    await expect(getComputedStyle(mark).backgroundColor).toMatch(/, 0\)$/u)
    await expect(
      page.getByRole('link', { name: 'Contar como foi' }),
    ).toBeVisible()
    // One sentence, no gap before its period (#966); the button after.
    await expect(
      page.getByText(
        (_, node) =>
          node?.tagName === 'P' &&
          node.textContent ===
            'Os Votos fecharam. Depois do filme, conte como foi.',
      ),
    ).toBeVisible()
  },
}

/** Confirmed, with where to watch it (#482). */
/** The Votos' match made it tonight's film (#1511): "Deu match". */
export const Match: Story = {
  args: {
    tonight: {
      film: 'tt9000403',
      title: 'A Volta do Mar',
      reason: 'Porque você e Iara gostam de Rui Tavares',
      confirmed: true,
      match: true,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: TONIGHT.match }),
    ).toBeVisible()
    await expect(page.getByText('A Volta do Mar')).toBeVisible()
  },
}

export const WhereToWatch: Story = {
  args: {
    tonight: {
      film: 'tt9000403',
      title: 'A Volta do Mar',
      reason: 'Porque você e Iara gostam de Rui Tavares',
      confirmed: true,
      watchProviders: WITH_LOGOS,
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /ver onde assistir/ }),
    ).toBeVisible()
  },
}

export const WithDetails: Story = {
  args: { details: FULL_DETAILS },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
    ).toBeVisible()
    await expect(page.getByText('Ficha técnica')).toBeVisible()
  },
}
