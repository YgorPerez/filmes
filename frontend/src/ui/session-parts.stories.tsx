// The Session's small parts: the Presentes' avatars, a date, "Nova Sessão"
// and the night's request.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import {
  Avatars,
  NewSessionLink,
  NightRequest,
  PersonAvatar,
  SessionDate,
} from './session-parts'

const PEOPLE = [
  { slug: 'bruno', name: 'Bruno' },
  { slug: 'iara', name: 'Iara' },
  { slug: 'quim', name: 'Quim' },
]

function Parts({
  items,
  note,
}: {
  items: readonly string[]
  note: string | null
}) {
  return (
    <div className="flex flex-col items-start gap-lg">
      <span data-testid="in-order">
        <Avatars people={PEOPLE} />
      </span>
      <span data-testid="reversed">
        <Avatars people={PEOPLE.toReversed()} />
      </span>
      <PersonAvatar person={PEOPLE[1]} people={PEOPLE.map((p) => p.slug)} />
      <SessionDate date="2026-11-20" />
      <NewSessionLink>Nova Sessão</NewSessionLink>
      <NightRequest items={items} note={note} />
    </div>
  )
}

const meta = {
  component: Parts,
  args: { items: ['leve', 'até 2h'], note: 'eu e a Iara' },
} satisfies Meta<typeof Parts>

export default meta

type Story = StoryObj<typeof meta>

export const WithItems: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('sex, 20 nov')).toBeVisible()
    // Her colour is her slug's, not her place in the list (#1224).
    const classOf = (testId: string, initial: string) =>
      within(canvas.getByTestId(testId)).getByText(initial).className
    for (const initial of ['B', 'I', 'Q'])
      await expect(classOf('reversed', initial)).toBe(
        classOf('in-order', initial),
      )
    await expect(
      canvas.getByRole('link', { name: 'Nova Sessão' }),
    ).toBeVisible()
  },
}

export const NoteOnly: Story = { args: { items: [] } }

export const NothingAsked: Story = { args: { items: [], note: null } }
