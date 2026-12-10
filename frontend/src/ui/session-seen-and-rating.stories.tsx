// The Sessão's "Já viram?" and "Classificação" (#1294), the Galeria's
// block in Ajustar's Filtros.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { SessionSeenAndRating } from './session-seen-and-rating'
import { SESSIONS } from './sessions.copy'

const meta = {
  parameters: { axe: true, tapTargets: true },
  component: SessionSeenAndRating,
  args: { asked: {} },
  decorators: [
    light,
    (Story) => (
      <form method="post" action="#">
        <Story />
      </form>
    ),
  ],
} satisfies Meta<typeof SessionSeenAndRating>

export default meta

type Story = StoryObj<typeof meta>

const sent = (canvas: HTMLElement) => {
  const form = canvas.querySelector('form')
  if (form === null) throw new Error('no form')
  return new FormData(form)
}

/** Nova Sessão: "Só o que ninguém viu" on, and the rating's line, the
 * age being the Presentes' (#1276). */
export const NewSession: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(sent(canvasElement).get('sem-ja-visto')).toBe('sim')
    await userEvent.click(
      page.getByRole('radio', { name: SESSIONS.form.unseenToo }),
    )
    await expect(sent(canvasElement).get('sem-ja-visto')).toBe('')
    await expect(page.getByText(SESSIONS.form.ratingByChild)).toBeVisible()
  },
}

export const NewSessionDark: Story = { decorators: [dark] }

/** Nova Sessão with no child marked: no line about the child's rating
 * (#1424). */
export const NewSessionNoChild: Story = {
  args: { withChild: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByText(SESSIONS.form.ratingByChild),
    ).toBeNull()
  },
}

/** Editar o pedido: the child's rating is a field here. */
export const EditRequest: Story = {
  args: {
    asked: { unseen: false, child: 10 },
    child: { people: [], attendees: [] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('radio', {
        name: SESSIONS.form.unseenToo,
      }),
    ).toBeChecked()
    await expect(sent(canvasElement).get('crianca')).toBe('10')
  },
}
