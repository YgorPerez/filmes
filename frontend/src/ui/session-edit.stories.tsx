// The edit form of an open Session's request and Restrições (#372), and
// the pages with no form: a told Session, a Dono who was not there.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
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
    // Nova Sessão's choices (#933): the Climas on the page.
    await expect(
      within(page.getByRole('group', { name: 'Clima' })).getByRole('checkbox', {
        name: 'leve',
      }),
    ).toBeChecked()
    await expect(
      page.getByRole('button', { name: 'Salvar e refazer' }),
    ).toBeVisible()
    // One fold, "Ajustar", and "Salvar como Programa" at the end of the
    // card (#1157, #1298).
    await expect(page.getByRole('button', { name: 'Ajustar' })).toBeVisible()
    const folds = [...canvasElement.querySelectorAll('details > summary')]
    await expect(folds.map((fold) => fold.textContent)).toEqual([
      'Salvar como Programa',
    ])
  },
}

export const Refused: Story = { args: { refusal: 'duracao' } }

/** From the Cartaz's acrescentar with a list filter (#1221): the form
 * comes with it, says so, and the save bar counts it as this edit's. */
export const FilledFromCartaz: Story = {
  args: {
    page: {
      ...meta.args.page,
      fields: {
        ...meta.args.page.fields,
        filters: { exclude: { genres: ['Animation'] } },
      },
      filled: { words: ['nada de animação'], before: {} },
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText(/“nada de animação”, do Cartaz, já está nos Filtros/u),
    ).toBeVisible()
    await expect(page.getByText(/^Entra: \+ 1 filtro\./u)).toBeVisible()
  },
}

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
    await userEvent.click(page.getByRole('button', { name: 'Ajustar' }))
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Ajustar' }),
    )
    await expect(
      sheet.getByRole('checkbox', { name: 'Só o que temos' }),
    ).toBeChecked()
    await expect(
      sheet.getByText('Netflix e Max, da Casa do Bruno'),
    ).toBeVisible()
  },
}
/** "Salvar como Programa" went through (#635). */
export const ProgramSaved: Story = { args: { programSaved: true } }

/** A child among the Presentes (#1116): one "Criança" on the page, the
 * box with her birth year, and in Ajustar another age in place of hers
 * (#1212). */
export const WithChild: Story = {
  args: {
    page: {
      id: '2026-11-20-luna',
      fields: { moods: [], child: 8 },
      attendees: ['bruno', 'luna'],
      people: [
        { person: 'bruno', name: 'Bruno', owner: true },
        {
          person: 'luna',
          name: 'Luna',
          owner: false,
          childAge: 8,
          childBirthYear: 2017,
        },
      ],
      moods: ['leve', 'tenso'],
      noMoods: ['leve', 'tenso'],
      ours: TO_PICK,
      ...PANEL,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('checkbox', { name: 'Criança de 8 anos' }),
    ).toBeChecked()
    await expect(page.getByText(/^Nasceu em 2017: conta 8 anos/)).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: /^Ajustar/ }))
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Ajustar' }),
    )
    await expect(
      sheet.getByRole('combobox', { name: /Outra idade/ }),
    ).toHaveValue('')
  },
}
