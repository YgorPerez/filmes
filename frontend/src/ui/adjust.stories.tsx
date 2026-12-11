// The list filters of Pedir filme (#1531, map #1503): the Galeria's filter
// groups, some in each step, with one state the form posts once.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { AdjustSection, FilterGroups, useRequestFilters } from './adjust'
import { GALLERY_OPTIONS } from './gallery.fixture'

const LISTS = { ...GALLERY_OPTIONS, moods: ['leve', 'pra rir', 'tenso'] }

/** Two steps' groups in a form, as Gênero e época and Origem e prêmios
 * draw them. */
function Held() {
  const filters = useRequestFilters({ lists: LISTS, initial: {} })
  return (
    <form
      method="post"
      action="#"
      aria-label="Nova Sessão"
      className="flex flex-col gap-xl bg-canvas p-4 font-ui text-fg"
    >
      {filters.fields}
      <AdjustSection title="Gênero e época">
        <FilterGroups filters={filters} ids={['genres']} />
      </AdjustSection>
      <AdjustSection title="Origem e prêmios" lead="De onde vem o filme.">
        <FilterGroups filters={filters} ids={['countries', 'awards']} />
      </AdjustSection>
    </form>
  )
}

const meta = {
  component: Held,
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

const posted = (root: HTMLElement) => {
  const form = root.querySelector('form')
  if (form === null) throw new Error('no form')
  return [...new FormData(form)].map(([k, v]) =>
    typeof v === 'string' ? `${k}=${v}` : k,
  )
}

export const Steps: Story = {}

// A chip of one step and one of another go in the one state, and the form
// posts both as the list filters.
export const PostsEachStepsChoice: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /^Drama/ }))
    await userEvent.click(canvas.getByRole('button', { name: /^Brasil/ }))
    const sent = posted(canvasElement)
    await expect(sent).toContain('genero=Drama')
    await expect(sent).toContain('pais=Q155')
  },
}
