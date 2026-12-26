import type { Meta, StoryObj } from '@storybook/react-vite'
import { createRef } from 'react'
import { expect, fn, userEvent } from 'storybook/test'
import { ListCard } from './list-card'
import { NewListForm } from './new-list-form'
import { dark, SAMPLE_FILMS } from './theme-decorators'

// The card of a Lista and the form of a new one (#2986).

const items = SAMPLE_FILMS.map(({ id, title }) => ({ film: id, title }))
/** None has a picture: the poster writes the title. */
const covers = {}
const LIST = {
  title: 'Para ver com a Iara',
  ranked: true,
  visibility: 'public',
  items,
} as const

export default {
  title: 'Design system/List card',
  parameters: { axe: true, tapTargets: true, layout: 'fullscreen' },
  decorators: [dark],
} satisfies Meta

/** Every card is as tall as the next: with room to spare, with none, and
 * with a long name. */
export const Cards: StoryObj = {
  render: () => (
    <ul className="grid gap-3 p-4 min-[560px]:grid-cols-2">
      {[
        LIST,
        { ...LIST, title: 'Rever um dia', items: items.slice(0, 1) },
        { ...LIST, title: 'Ainda vazia', visibility: 'private', items: [] },
        {
          ...LIST,
          title:
            'Filmes de estrada para quando a viagem demora mais do que devia',
        },
      ].map((list) => (
        <li key={list.title} className="min-w-0">
          <ListCard
            href="/listas/1"
            list={list as typeof LIST}
            covers={covers}
          />
        </li>
      ))}
    </ul>
  ),
}

const send = fn()

/** Without a title it says so and sends nothing. */
export const Form: StoryObj = {
  render: () => (
    <div className="max-w-96 p-4">
      <NewListForm
        field={createRef()}
        hint="Começa privada."
        busy={false}
        failed={false}
        send={send}
      />
    </div>
  ),
  play: async ({ canvas }) => {
    const title = canvas.getByRole('textbox', { name: 'Título' })
    await userEvent.type(title, '  {Enter}')
    await expect(title).toHaveAccessibleDescription(/Dê um título à Lista/)
    await expect(send).not.toHaveBeenCalled()
    await userEvent.type(title, 'Portos{Enter}')
    await expect(send).toHaveBeenCalledWith(expect.anything(), 'Portos')
  },
}

/** No Lista came of the last try. */
export const FormFailed: StoryObj = {
  render: () => (
    <div className="max-w-96 p-4">
      <NewListForm
        field={createRef()}
        hint="Começa privada."
        busy={false}
        failed
        send={send}
      />
    </div>
  ),
}
