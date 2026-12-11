// A Casa's page (#487): who is in it, putting one more in and taking one
// out, and renaming and deleting it at the bottom.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { POPULARITY } from './dj-panel.fixture'
import { HouseholdScreen } from './household'
import { HOUSEHOLD } from './households.fixture'
import { HOUSEHOLDS } from './households.copy'
import { LIST_SECTION } from './household-list.fixture'
import { TWO } from './group-stats.fixture'

const meta = {
  component: HouseholdScreen,
  args: { household: HOUSEHOLD, self: 'bruno' },
} satisfies Meta<typeof HouseholdScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Members: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Iara's Tirar is quiet; its confirmation removes (#1428).
    await userEvent.click(canvas.getAllByText('Tirar')[0] as HTMLElement)
    const remove = canvas.getByRole('button', {
      name: HOUSEHOLDS.page.removeLabel('Iara'),
    })
    await expect(remove).toBeVisible()
    await expect(remove.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Casa do Bruno',
    )
    await expect(
      canvas.getByText('3 pessoas · criada por Bruno em 1 nov 2026'),
    ).toBeVisible()
    const members = within(
      canvas.getByRole('region', { name: 'Quem está' }),
    ).getAllByRole('listitem')
    await expect(members.map((m) => m.textContent)).toEqual([
      'BBrunoDonovocê · último Dono',
      'IIaraTirar IaraTirar Iara da Casa',
      'TTeoTirar TeoTirar Teo da Casa',
    ])
    // The last Dono has no "Tirar"; the others post their slug.
    const out = canvas.getByRole<HTMLFormElement>('form', {
      name: 'Tirar Iara da Casa',
    })
    await expect(out).toHaveAttribute('action', '/casas/casa-do-bruno/acao')
    await expect([...new FormData(out)]).toEqual([
      ['acao', 'tirar'],
      ['pessoa', 'iara'],
    ])
    // The Sessões da Casa sit after the Serviços.
    await expect(
      canvas.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['Quem está', 'Serviços', 'Sessões da Casa'])
  },
}

/** Putting one of the others in: no one is picked until she picks
 * (#938); and the rename, in the head's ⋯ (#1461), starts from the name. */
export const PutInAndRename: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    const add = within(canvas.getByRole('form', { name: 'Pôr na Casa' }))
    await expect(add.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Escolha uma Pessoa',
      'Quim',
      'Vera',
    ])
    const pick = add.getByRole('combobox')
    await expect(pick).toHaveValue('')
    await expect(pick).toBeRequired()
    await userEvent.click(canvas.getByLabelText(HOUSEHOLDS.page.menu))
    await userEvent.click(canvas.getByText(HOUSEHOLDS.page.rename))
    const rename = canvas.getByRole('form', { name: 'Renomear' })
    await expect(within(rename).getByRole('textbox')).toHaveValue(
      'Casa do Bruno',
    )
  },
}

/** Another member's page: the last Dono is named, and is not her. */
export const SeenByAnotherMember: Story = {
  args: { self: 'iara' },
  play: async ({ canvasElement }) => {
    const bruno = within(canvasElement)
      .getAllByRole('listitem')
      .find((row) => row.textContent?.includes('Bruno'))
    await expect(bruno?.textContent).toContain('último Dono')
    await expect(bruno?.textContent).not.toContain('você')
  },
}

/** The delete asks first: it sits in a fold of the head's ⋯ (#1461),
 * with what stays. */
export const Delete: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByLabelText(HOUSEHOLDS.page.menu))
    await userEvent.click(canvas.getByText(HOUSEHOLDS.page.delete))
    await expect(
      canvas.getByRole('button', {
        name: HOUSEHOLDS.page.deleteConfirm(HOUSEHOLD.name),
      }),
    ).toBeVisible()
  },
}

export const Added: Story = {
  args: { notice: 'posta' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Pessoa posta na Casa.',
    )
  },
}

export const NameRefused: Story = { args: { refusal: 'nome-longo' } }

/** A refused name opens the rename, with why. */
export const NameMissing: Story = {
  args: { refusal: 'nome' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('A Casa precisa de um nome.'),
    ).toBeVisible()
    await expect(
      canvasElement.ownerDocument.getElementById('renomear'),
    ).toHaveAttribute('open')
  },
}

/** A refusal that is not about the name goes at the top. */
export const LastOwner: Story = {
  args: { refusal: 'ultimo-dono' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'último Dono',
    )
  },
}

export const Everyone: Story = {
  args: { household: { ...HOUSEHOLD, others: [] } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Todas as Pessoas já estão nesta Casa.'),
    ).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { household: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Não deu',
    )
  },
}

/** The Padrões (#489), between the members and the bottom folds. */
export const WithDefaults: Story = {
  args: {
    defaults: {
      choices: {
        moods: ['leve', 'pra rir'],
        noMoods: ['assustador'],
        sliders: [POPULARITY],
      },
      saved: true,
    },
  },
}

/** With the Lista da Casa between the members and the folds (#502). */
export const WithList: Story = {
  args: { list: { section: LIST_SECTION } },
}

/** The Casa's Estatísticas (#626) after its Sessões. */
export const WithStats: Story = {
  args: { stats: TWO },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: 'Estatísticas da Casa',
      }),
    ).toBeVisible()
  },
}
