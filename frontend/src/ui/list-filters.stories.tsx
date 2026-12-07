// The list filters' band and sheet (#989, map #985), as the Galeria and
// Nova Sessão share them: here over a bare state, with a count that
// answers at once.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import type { ListState } from '#/content/list-filter-params'
import { light } from './ds/theme-decorators'
import { GALLERY_OPTIONS } from './gallery.fixture'
import { listGroups } from './list-filter-groups'
import { ListFilterControls } from './list-filters'

const count = () => Promise.resolve(42)
const same = (state: ListState) => state
const next = (_: ListState, state: ListState) => state

function Controls({ initial }: { initial: ListState }) {
  const [applied, setApplied] = useState(initial)
  return (
    <ListFilterControls
      applied={applied}
      groups={(state) => listGroups(GALLERY_OPTIONS, state)}
      listOf={same}
      withList={next}
      count={count}
      onApply={setApplied}
      onFound={() => undefined}
    />
  )
}

const meta = {
  component: Controls,
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
  args: { initial: { genres: { Comedy: 'include' } } },
} satisfies Meta<typeof Controls>

export default meta

type Story = StoryObj<typeof meta>

/** A tap includes, the next excludes; the button counts what is left. */
export const IncludeAndExclude: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: /^Filtros/ }),
    )
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await userEvent.click(sheet.getByRole('button', { name: /^Terror/ }))
    await userEvent.click(sheet.getByRole('button', { name: /^Terror/ }))
    await userEvent.click(
      await sheet.findByRole('button', { name: 'Ver 42 filmes' }),
    )
    await expect(
      within(canvasElement).getByRole('button', { name: 'Tirar sem Terror' }),
    ).toBeVisible()
  },
}
