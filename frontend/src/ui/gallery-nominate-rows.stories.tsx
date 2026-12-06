// The Galeria's Indicação (#567): the rows of a poster's "…" menu with two
// open Sessions, with none ("Nova Sessão com este"), and the refusal at
// the foot of the Galeria after a Veto keeps the film out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import type { NominationSession } from '#/content/gallery-nominate'
import { GalleryScreen } from './gallery'
import { NominateRows } from './gallery-nominate-rows'
import { GALLERY_PAGE } from './gallery.fixture'

const film = GALLERY_PAGE.films[0]!

const SESSIONS: NominationSession[] = [
  { id: '2026-11-20-a', date: '2026-11-20', others: ['Iara', 'Teo'] },
  { id: '2026-11-18-b', date: '2026-11-18', others: [] },
]

const meta = {
  component: NominateRows,
  args: { film, sessions: SESSIONS, onNominate: fn() },
  decorators: [
    (Story) => (
      <div className="w-max rounded-card border border-rule bg-surface p-xs">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NominateRows>

export default meta

type Story = StoryObj<typeof meta>

/** Two open Sessions where she is a Presente: a row each. */
export const WithSessions: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('group', { name: 'Indicar para a Sessão' }),
    ).toBeVisible()
    await userEvent.click(
      page.getByRole('button', {
        name: 'Sessão de sex, 20 nov com Iara e Teo',
      }),
    )
    await expect(args.onNominate).toHaveBeenCalledWith('2026-11-20-a')
  },
}

/** No open Session: a new one like the film. */
export const NoOpenSession: Story = {
  args: { sessions: [] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: 'Nova Sessão com este',
      }),
    ).toHaveAttribute('href', `/sessoes/nova?parecido=${film.id}`)
  },
}

/** A Veto kept the film out: the reason at the foot of the Galeria. */
export const Refused: Story = {
  decorators: [],
  render: () => (
    <GalleryScreen
      gallery={GALLERY_PAGE}
      search={{}}
      sessions={SESSIONS}
      sendNominate={() =>
        Promise.resolve({
          refused: `${film.title} tem o Veto de Iara (terror)`,
        })
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const poster = within(
      page
        .getByRole('link', { name: new RegExp(`^${film.title} \\(`) })
        .closest('li')!,
    )
    await userEvent.click(poster.getByText('Mais ações'))
    await userEvent.click(
      await poster.findByRole('button', { name: /^Sessão de sex, 20 nov/ }),
    )
    await expect(await page.findByRole('status')).toHaveTextContent(
      `Não entrou: ${film.title} tem o Veto de Iara (terror).`,
    )
  },
}
