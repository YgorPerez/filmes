// The edit form of an open Session's request and Restrições (#372), on
// Pedir filme's summary (#1481), and the pages with no form: a told
// Session, a Dono who was not there.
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
import { REQUEST_STEPS } from './request-steps.copy'

/** From the summary, a tap on a step's line opens that step (#1481). */
async function openStep(canvasElement: HTMLElement, line: string) {
  await userEvent.click(
    within(canvasElement).getByRole('button', {
      name: new RegExp(`^${line}: `, 'u'),
    }),
  )
}

const meta = {
  component: SessionEditScreen,
  args: {
    id: '2026-11-20-iara',
    // The summary, as the stories below show it; the edit itself opens on
    // step 1 (#1504, `FirstStep`).
    step: 'resumo',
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
    // Pedir filme's summary (#1481), filled with the version.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Editar o pedido' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: /^Clima: leve\. Mudar$/u }),
    ).toBeVisible()
    await expect(page.getByLabelText(/O pedido/)).toHaveValue('algo bom')
    await expect(
      page.getByRole('button', { name: 'Salvar e refazer' }),
    ).toBeVisible()
    // "Ajustar" under the Ajuste fino, and "Salvar como Programa" (#1298).
    await expect(page.getByRole('button', { name: /^Ajustar/u })).toBeVisible()
    const folds = [...canvasElement.querySelectorAll('details > summary')]
    // "Ano exato" is the Limites step's (#1506).
    await expect(folds.map((fold) => fold.textContent)).toEqual([
      'Ano exato',
      'Salvar como Programa',
    ])
    // A line opens its step, Voltar comes back to the summary.
    await openStep(canvasElement, REQUEST_STEPS.steps.quem.line)
    await expect(page.getByRole('checkbox', { name: /Iara/ })).toBeChecked()
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Voltar' }))
    await expect(
      page.getByRole('heading', { level: 1, name: 'Editar o pedido' }),
    ).toBeVisible()
  },
}

/** The edit opens on step 1, Quem, with no "Tanto faz" (#1504). */
export const FirstStep: Story = {
  args: { step: undefined },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: REQUEST_STEPS.steps.quem.title,
      }),
    ).toBeVisible()
    await expect(
      page.queryByRole('button', { name: REQUEST_STEPS.any }),
    ).toBeNull()
  },
}

/** A refusal comes back on its step's screen (#1481). */
export const Refused: Story = {
  args: { refusal: 'duracao', step: undefined },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: REQUEST_STEPS.steps.tempo.title,
      }),
    ).toBeVisible()
  },
}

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
    await openStep(canvasElement, REQUEST_STEPS.steps.onde.line)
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

/** A child among the Presentes (#1116): the box with her birth year on
 * the Limites step, and in Ajustar another age in place of hers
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
    await openStep(canvasElement, REQUEST_STEPS.steps.limites.line)
    await expect(
      page.getByRole('checkbox', { name: 'Criança de 8 anos' }),
    ).toBeChecked()
    await expect(page.getByText(/^Nasceu em 2017: conta 8 anos/)).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Voltar' }))
    await userEvent.click(page.getByRole('button', { name: /^Ajustar/ }))
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Ajustar' }),
    )
    await expect(
      sheet.getByRole('combobox', { name: /Outra idade/ }),
    ).toHaveValue('')
  },
}
