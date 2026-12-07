// The edit form of an open Session's request and Restrições (#372), and
// the pages with no form: a told Session, a Dono who was not there.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ERA, POPULARITY, DISCOVERY } from './dj-panel.fixture'
import { FROM_HOUSEHOLD, TO_PICK } from './only-ours.fixture'
import { POPULAR_TAGS } from './tag-picker.fixture'

const PANEL = {
  sliders: [POPULARITY, ERA, DISCOVERY],
  popularTags: POPULAR_TAGS,
  kind: 'film' as const,
}
import { SessionEditScreen } from './session-edit'

const meta = {
  component: SessionEditScreen,
  args: {
    id: '2026-11-20-iara',
    page: {
      id: '2026-11-20-iara',
      fields: {
        request: 'algo bom',
        moods: ['leve'],
        maxDuration: 120,
        minDuration: 90,
        noSlow: true,
        minRating: 8,
        similar: ['tt9006701'],
        panel: { era: 4 },
        tags: ['heist'],
      },
      moods: ['leve', 'tenso', 'terror', 'conhecido', 'desconhecido'],
      noMoods: ['leve', 'tenso', 'terror'],
      ours: TO_PICK,
      ...PANEL,
      attendees: ['bruno', 'iara'],
      people: [
        { person: 'bruno', name: 'Bruno', owner: true },
        { person: 'iara', name: 'Iara', owner: false },
        { person: 'teo', name: 'Teo', owner: false },
      ],
    },
  },
} satisfies Meta<typeof SessionEditScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Filled: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByLabelText(/O pedido/)).toHaveValue('algo bom')
    await expect(page.getByRole('checkbox', { name: /Iara/ })).toBeChecked()
    // Nova Sessão's choices (#933): the Climas on the page, the Painel.
    await expect(
      within(page.getByRole('region', { name: 'Clima' })).getByRole(
        'checkbox',
        { name: 'leve' },
      ),
    ).toBeChecked()
    await expect(
      page.getByRole('link', { name: 'Ajustar o Painel' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Salvar e refazer' }),
    ).toBeVisible()
    // Nova Sessão's folds, in its order, Salvar como Programa above
    // Salvar e refazer (#971).
    const folds = [...canvasElement.querySelectorAll('details > summary')]
    await expect(folds.map((fold) => fold.textContent)).toEqual([
      'Parecido com um filme?',
      'Com um diretor ou ator?',
      'Mais opções',
      'Salvar como Programa',
    ])
  },
}

export const Refused: Story = { args: { refusal: 'duracao' } }

export const Told: Story = {
  args: { page: 'closed' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/já foi contada/),
    ).toBeVisible()
  },
}

export const Absent: Story = { args: { page: 'absent' } }

/** Só o que temos on, with the Casa's services (#500). */
export const OnlyOursFromHousehold: Story = {
  args: {
    page: {
      id: '2026-11-20-iara',
      fields: { moods: [], onlyOurs: { services: [8, 1899] } },
      attendees: ['bruno', 'iara'],
      people: [
        { person: 'bruno', name: 'Bruno', owner: true },
        { person: 'iara', name: 'Iara', owner: false },
      ],
      moods: ['leve', 'tenso'],
      noMoods: ['leve', 'tenso'],
      ours: FROM_HOUSEHOLD,
      ...PANEL,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('checkbox', { name: 'Só o que temos' }),
    ).toBeChecked()
    await expect(
      page.getByText('Netflix e Max, da Casa do Bruno'),
    ).toBeVisible()
  },
}
/** "Salvar como Programa" went through (#635). */
export const ProgramSaved: Story = { args: { programSaved: true } }
