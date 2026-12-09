// The Casas (#487): the Dono's list, and the new-Casa form.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HOUSEHOLD_LIST, PEOPLE } from './households.fixture'
import { HouseholdList, NewHousehold } from './households'
import { HOUSEHOLDS } from './households.copy'

const meta = {
  component: HouseholdList,
  args: { households: HOUSEHOLD_LIST },
} satisfies Meta<typeof HouseholdList>

export default meta

type Story = StoryObj<typeof meta>

export const List: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('list', { name: HOUSEHOLDS.title }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: HOUSEHOLDS.create }),
    ).toHaveAttribute('href', '/casas/nova')
    // Each Casa a link, with its members.
    await expect(
      canvas
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Você', '/voce'],
      ['Casa do BrunoBruno, Iara e Teo', '/casas/casa-do-bruno'],
      ['Vôlei de domingoVera', '/casas/volei'],
      ['Nova Casa', '/casas/nova'],
    ])
  },
}

export const NoCasa: Story = {
  args: { households: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/nenhuma Casa/)).toBeVisible()
  },
}

export const Deleted: Story = {
  args: { deleted: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Casa excluída',
    )
  },
}

export const Gone: Story = {
  args: { gone: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'não existe mais',
    )
  },
}

/** The engine cannot run: no Nova Casa. */
export const Unavailable: Story = {
  args: { households: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert')).toHaveTextContent('Não deu')
    await expect(canvas.queryByRole('link', { name: 'Nova Casa' })).toBeNull()
  },
}

/** The new-Casa form: the name and who else, each on a 44px row. */
export const New: Story = {
  parameters: { tapTargets: true },
  render: () => <NewHousehold people={PEOPLE} />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    const iara = canvas.getByRole('checkbox', { name: 'Iara' })
    await userEvent.click(iara)
    await expect(iara).toBeChecked()
    const row = iara.closest('label')?.getBoundingClientRect()
    await expect(row?.height).toBeGreaterThanOrEqual(44)
    // What the form posts: a name and the Pessoas checked.
    const form = canvas.getByRole('form', { name: 'Nova Casa' })
    await expect(form).toHaveAttribute('action', '/casas/nova/enviar')
    await expect(
      within(form)
        .getAllByRole<HTMLInputElement>('checkbox')
        .map((box) => box.value),
    ).toEqual(['iara', 'teo'])
    await expect(
      within(form).getByRole('textbox', { name: /Nome da Casa/ }),
    ).toBeVisible()
  },
}

/** The name it refused is marked, with what she typed. */
export const NewRefused: Story = {
  render: () => (
    <NewHousehold people={PEOPLE} refusal="nome-longo" name="Um nome longo" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const name = canvas.getByRole('textbox', { name: /Nome da Casa/ })
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toHaveValue('Um nome longo')
    await expect(
      canvas.getByText('O nome da Casa vai até 60 letras.'),
    ).toBeVisible()
  },
}

/** A refusal that is not about the name goes over the form. */
export const NewRefusedPerson: Story = {
  render: () => <NewHousehold people={PEOPLE} refusal="pessoa" />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'não existe mais',
    )
  },
}

export const NewAlone: Story = {
  render: () => <NewHousehold people={[]} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/Ainda não há outras Pessoas/),
    ).toBeVisible()
  },
}

/** The page that cannot open has no form. */
export const NewUnavailable: Story = {
  render: () => <NewHousehold people={null} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('form')).toBeNull()
  },
}
