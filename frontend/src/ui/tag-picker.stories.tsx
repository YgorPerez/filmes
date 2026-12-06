// The tag picker (#588): the field that searches the tag vocabulary, the
// chips that pull ("puxa") or keep only their films ("só"), and the popular
// tags under the field.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { startingTags, useTagChips } from './tag-chips'
import { TagPicker } from './tag-picker'
import { POPULAR_TAGS, searchFixtureTags } from './tag-picker.fixture'

/** The picker, its chips held here as the Painel holds them. */
function Held({
  tags,
  live = true,
}: {
  tags?: { tags?: string[]; onlyTags?: string[] }
  live?: boolean
}) {
  const chips = useTagChips(() => startingTags(tags ?? {}, POPULAR_TAGS))
  return (
    <form aria-label="Tags" className="max-w-xl">
      <TagPicker
        popular={POPULAR_TAGS}
        chips={chips}
        search={searchFixtureTags}
        live={live}
      />
    </form>
  )
}

const meta = {
  component: Held,
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

const posted = (canvasElement: HTMLElement, name: string) =>
  new FormData(canvasElement.querySelector('form') ?? undefined)
    .getAll(name)
    .map(String)

/** Typing finds a tag by its pt-BR label, the English name under it;
 * picking it makes a chip that pulls. */
export const Search: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(
      canvas.getByRole('searchbox', { name: 'Subgênero ou tag' }),
      'loop',
    )
    const result = await canvas.findByRole('button', {
      name: 'Pôr loop temporal',
    })
    await expect(result).toHaveTextContent('time loop')
    await userEvent.click(result)
    await expect(posted(canvasElement, 'tags')).toEqual(['time loop'])
    await expect(posted(canvasElement, 'so-tags')).toEqual([])
  },
}

/** A chip set to "só" posts `so-tags` too; Tirar takes it out. */
export const OnlyAndRemove: Story = {
  args: { tags: { tags: ['heist'] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const mode = canvas.getByRole('group', { name: 'Como assalto pesa' })
    await userEvent.click(within(mode).getByRole('button', { name: 'só' }))
    await expect(posted(canvasElement, 'so-tags')).toEqual(['heist'])
    await userEvent.click(canvas.getByRole('button', { name: 'Tirar assalto' }))
    await waitFor(() => expect(posted(canvasElement, 'tags')).toEqual([]))
  },
}

/** A popular tag goes in with a tap, and leaves the suggestions. */
export const Popular: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Pôr road trip' }))
    await expect(posted(canvasElement, 'tags')).toEqual(['road trip'])
    await expect(
      canvas.queryByRole('button', { name: 'Pôr road trip' }),
    ).toBeNull()
  },
}

/** Before the JavaScript: the popular tags are checkboxes. */
export const Plain: Story = {
  args: { live: false, tags: { tags: ['heist'] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('checkbox', { name: 'assalto' }),
    ).toBeChecked()
    await expect(posted(canvasElement, 'tags')).toEqual(['heist'])
  },
}
