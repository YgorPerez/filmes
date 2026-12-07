// Nova Sessão's and Editar o pedido's list filters (#989, map #985): the
// band and the sheet inside the request's form, whose hidden fields post
// what is on.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { GALLERY_OPTIONS } from './gallery.fixture'
import { SessionFilters } from './session-filters'

const meta = {
  component: SessionFilters,
  parameters: { axe: true, tapTargets: true },
  args: {
    lists: { ...GALLERY_OPTIONS, moods: ['leve', 'pra rir', 'tenso'] },
    initial: { moods: { tenso: 'exclude' }, genres: { Drama: 'include' } },
    kind: 'film',
    count: () => Promise.resolve(87),
  },
  // No theme frame: the old page's card and the design system's pieces
  // both follow the page's theme, as on Nova Sessão.
  decorators: [
    (Story) => (
      <form
        method="post"
        action="#"
        aria-label="Nova Sessão"
        className="bg-canvas p-4 font-ui text-fg"
      >
        <Story />
      </form>
    ),
  ],
} satisfies Meta<typeof SessionFilters>

export default meta

type Story = StoryObj<typeof meta>

const posted = (root: HTMLElement) => {
  const form = root.querySelector('form')
  if (form === null) throw new Error('no form')
  return [...new FormData(form)].map(([k, v]) =>
    typeof v === 'string' ? `${k}=${v}` : k,
  )
}

/** What a draft asked, on the band and in the form's fields. */
export const FromDraft: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Tirar sem tenso' }),
    ).toBeVisible()
    await expect(posted(canvasElement)).toEqual([
      'genero=Drama',
      'sem-climas=tenso',
    ])
  },
}

/** A Clima kept only, applied from the sheet. */
export const OnlyAMood: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: /^Filtros/ }),
    )
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await userEvent.click(sheet.getByRole('button', { name: /^leve/ }))
    await userEvent.click(
      await sheet.findByRole('button', { name: 'Usar filtros · 87 filmes' }),
    )
    await expect(posted(canvasElement)).toContain('so-climas=leve')
  },
}

/** Séries de TV: the button counts series. */
export const Shows: Story = {
  args: { kind: 'show', initial: {} },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: /^Filtros/ }),
    )
    const apply = await within(document.body).findByRole('button', {
      name: 'Usar filtros · 87 séries',
    })
    await expect(apply).toBeVisible()
    await userEvent.click(apply)
  },
}
