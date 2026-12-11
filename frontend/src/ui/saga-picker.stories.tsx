// The Sagas picker (#1490): the best-known Sagas' covers, the name
// search; a tap opens the saga's sheet (#1513).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import type { SagaCard, SagaChoice, SagaReaders } from '#/content/sagas'
import { SagaPicker } from './saga-picker'
import { SAGA_PICKER as COPY } from './saga-picker.copy'
import { SAGA_SHEET as SHEET } from './saga-sheet.copy'

const ACTION = '/participar/sagas?sessao=s&chave=k&presente=marina'

const SAGAS: SagaCard[] = [
  { id: 'Q1', label: 'Trilogia da Fronteira', films: 3, poster: null },
  { id: 'Q2', label: 'Trilogia do Cais', films: 4, poster: null },
  { id: 'Q3', label: 'Díptico dos Lados', films: 2, poster: null },
  { id: 'Q4', label: 'Universo Estelar', films: 2, poster: null },
]

const CAIS: SagaChoice = {
  id: 'Q2',
  label: 'Trilogia do Cais',
  films: [
    { id: 'tt1', title: 'Cais', year: 2015, seen: false, poster: null },
    { id: 'tt2', title: 'Cais 2', year: 2017, seen: false, poster: null },
    { id: 'tt3', title: 'Cais 3', year: 2019, seen: true, poster: null },
    { id: 'tt4', title: 'Cais: O Fim', year: 2022, seen: false, poster: null },
  ],
}

const READERS: SagaReaders = {
  search: async (query) =>
    SAGAS.filter((s) =>
      s.label.toLocaleLowerCase('pt-BR').includes(query ?? ''),
    ),
  films: async (saga) => (saga === 'Q2' ? CAIS : null),
}

const meta = {
  component: SagaPicker,
  args: { sagas: SAGAS, readers: READERS, action: ACTION },
} satisfies Meta<typeof SagaPicker>

export default meta

type Story = StoryObj<typeof meta>

/** The covers; a tap opens the saga in its sheet, never a list in the
 * page, and closing it comes back to the covers. */
export const Pick: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: COPY.open('Trilogia do Cais', 4) }),
    )
    const sheet = await within(document.body).findByRole('dialog', {
      name: 'Trilogia do Cais',
    })
    await expect(within(sheet).getByText(SHEET.marked(4, 4))).toBeVisible()
    await expect(canvas.queryByRole('checkbox')).toBeNull()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }))
    await expect(
      within(document.body).queryByRole('dialog', { name: 'Trilogia do Cais' }),
    ).toBeNull()
    await expect(
      canvas.getByRole('button', { name: COPY.open('Universo Estelar', 2) }),
    ).toBeVisible()
  },
}

/** A name search, and the way back to the best known. */
export const Search: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const field = canvas.getByRole('searchbox', { name: /Buscar uma saga/u })
    await userEvent.type(field, 'c{Enter}')
    await expect(canvas.getByText(COPY.short)).toBeVisible()
    await userEvent.type(field, 'ais{Enter}')
    await expect(
      await canvas.findByRole('button', {
        name: COPY.open('Trilogia do Cais', 4),
      }),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: COPY.open('Universo Estelar', 2) }),
    ).toBeNull()
    await userEvent.clear(field)
    await userEvent.type(field, 'nada{Enter}')
    await expect(await canvas.findByText(COPY.none('nada'))).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: COPY.famous }))
    await expect(
      canvas.getByRole('button', { name: COPY.open('Universo Estelar', 2) }),
    ).toBeVisible()
  },
}

/** The field searches as she types, without Enter (#1653). */
export const AsSheTypes: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const field = canvas.getByRole('searchbox', { name: /Buscar uma saga/u })
    await userEvent.type(field, 'cais')
    // The best known are on screen until the search answers.
    await waitFor(() =>
      expect(
        canvas.queryByRole('button', {
          name: COPY.open('Universo Estelar', 2),
        }),
      ).toBeNull(),
    )
    await expect(
      canvas.getByRole('button', { name: COPY.open('Trilogia do Cais', 4) }),
    ).toBeVisible()
  },
}

/** While the covers come, and when they could not be read. */
export const Loading: Story = { args: { sagas: null, loading: true } }

export const Failed: Story = {
  args: { sagas: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(COPY.failed)).toBeVisible()
  },
}
