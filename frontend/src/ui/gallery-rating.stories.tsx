// The Galeria's rating mode (#569): a Pessoa with no Nota yet, the strip a
// tap opens, twelve films in the draft, the page after Pronto, and the
// Sagas shelf (#1508).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import type { RatingModeView } from '#/platform/gallery-rating'
import { GALLERY_PAGE } from './gallery.fixture'
import { GalleryRatingScreen } from './gallery-rating'
import { SagaPicker } from './saga-picker'
import { SAGA_PICKER } from './saga-picker.copy'

const ALEX: RatingModeView = {
  kind: 'page',
  person: 'alex',
  name: 'Alex',
  self: false,
  rated: 0,
  needed: 20,
  imported: false,
  gallery: {
    films: GALLERY_PAGE.films,
    total: GALLERY_PAGE.total,
    next: null,
    options: GALLERY_PAGE.options,
  },
}

const meta = {
  component: GalleryRatingScreen,
  args: { view: ALEX, gallery: GALLERY_PAGE, search: { pessoa: 'alex' } },
  beforeEach: () => {
    try {
      window.localStorage.removeItem('filmes-galeria-nao-vi:alex')
    } catch {
      // No storage: nothing was hidden.
    }
  },
} satisfies Meta<typeof GalleryRatingScreen>

export default meta

type Story = StoryObj<typeof meta>

const posters = (canvas: HTMLElement) =>
  within(within(canvas).getByRole('list', { name: 'Filmes' })).getAllByRole(
    'button',
  )

/** A Pessoa with no Nota: the whole way to the ruler's 20 ahead, and
 * "Traga o gosto de Alex" above the grid (#1538). */
export const EmptyPessoa: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Avaliando como Alex')).toBeVisible()
    await expect(
      page.getByText('Mais 20 notas e a gente começa a acertar'),
    ).toBeVisible()
    // No bar with nothing to save (#1558).
    await expect(page.queryByRole('button', { name: 'Pronto' })).toBeNull()
    // No Nota and no import: every import source first (#1538).
    await expect(
      page.getByRole('heading', { name: 'Traga o gosto de Alex' }),
    ).toBeVisible()
  },
}

/** A tap on a poster: the 1–10 strip at the foot of the screen, opened
 * without scrolling the page (#968), a dialog (#1558). */
export const StripOpen: Story = {
  play: async ({ canvasElement }) => {
    // The search, shelves and bar sit above the grid (#1508): the poster
    // is brought into sight first, and the tap must not scroll more.
    const poster = posters(canvasElement)[0]!
    poster.scrollIntoView({ block: 'center' })
    const before = window.scrollY
    await userEvent.click(poster)
    await expect(window.scrollY).toBe(before)
    await expect(
      within(canvasElement).getByRole('dialog', {
        name: 'Nota de Pequenos Milagres',
      }),
    ).toBeVisible()
  },
}

/** Esc closes the strip and gives the focus back to the poster, and with
 * nothing to save no bar stays (#1558). */
export const StripCloses: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const poster = posters(canvasElement)[0]!
    await userEvent.click(poster)
    await expect(
      page.getByRole('dialog', { name: 'Nota de Pequenos Milagres' }),
    ).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(page.queryByRole('dialog')).toBeNull()
    await expect(poster).toHaveFocus()
    await expect(page.queryByRole('button', { name: 'Pronto' })).toBeNull()
  },
}

/** Twelve films in the draft, not written yet: eleven Notas by the digits,
 * one seen. Each tapped poster keeps its title (#968). */
export const TwelvePending: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    for (const [i, button] of posters(canvasElement).slice(0, 11).entries()) {
      await userEvent.click(button)
      await userEvent.keyboard(String((i % 9) + 1))
    }
    await userEvent.click(posters(canvasElement)[11]!)
    await userEvent.click(page.getByRole('button', { name: 'Vi, sem nota' }))
    await expect(
      page.getByText('11 notas · 1 vista sem nota, a gravar'),
    ).toBeVisible()
    // The goal counts only what is written, and says the rest waits (#968).
    await expect(
      page.getByText(
        'Mais 20 notas e a gente começa a acertar. 11 notas esperando o Pronto',
      ),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pronto' })).toBeEnabled()
  },
}

/** Back from Pronto: what was written, and 6 Notas of 20. */
export const AfterPronto: Story = {
  args: {
    view: { ...ALEX, rated: 6 },
    search: { pessoa: 'alex', feito: 7, vistos: 1 },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent(
      '7 notas salvas e 1 filme visto sem nota.',
    )
    await expect(
      page.getByText('Mais 14 notas e a gente começa a acertar'),
    ).toBeVisible()
  },
}

/** The Sagas shelf on (#1508): the saga covers in place of the
 * grid, under the same search, shelves and quick filters. */
export const SagasShelf: Story = {
  args: {
    search: { pessoa: 'alex', sagas: 'sim' },
    sagas: (
      <SagaPicker
        sagas={[
          { id: 'Q1', label: 'Trilogia da Fronteira', films: 3, poster: null },
          { id: 'Q2', label: 'Trilogia do Cais', films: 4, poster: null },
        ]}
        readers={{ search: async () => [], films: async () => null }}
        action="/sagas/enviar?pessoa=alex"
        name="Alex"
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: SAGA_PICKER.title }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: /Sagas/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.queryByRole('list', { name: 'Filmes' })).toBeNull()
  },
}

/** Another Dono: she rates for herself. */
export const OtherDono: Story = {
  args: {
    view: { kind: 'refused', reason: 'dono' },
    search: { pessoa: 'vera' },
  },
}

/** A Pessoa with no birth year (#1222, #1278): the ask is open above the
 * grid, with her page's year field, which comes back here at her age;
 * "Alex não é criança" shuts it. */
export const AsksAge: Story = {
  args: { view: { ...ALEX, askAge: true } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Alex é criança?' }),
    ).toBeVisible()
    const form = page.getByRole('form', { name: 'Idade' })
    await expect(
      within(form).getByLabelText(/^Ano em que nasceu/),
    ).toBeVisible()
    await expect(
      form.querySelector('input[name="voltar"]')?.getAttribute('value'),
    ).toBe('avaliar')
    await userEvent.click(
      page.getByRole('button', { name: 'Alex não é criança' }),
    )
    await expect(
      page.queryByRole('heading', { name: 'Alex é criança?' }),
    ).toBeNull()
    window.localStorage.removeItem('filmes-avaliar-nao-crianca:alex')
  },
}
