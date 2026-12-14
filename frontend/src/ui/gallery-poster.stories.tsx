// A poster of the Galeria (#562): idle, under the Nota prevista order with
// how sure it is (#1702), with its 1–10 strip open, rated
// (with Desfazer), seen without a Nota, and "Quero ver" off, on and
// imported (#566), a bookmark beside Já vi since #1043. The menu in a phone's grid (#970): inside the window,
// its long rows wrapped.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryPoster, SeenSheet } from './gallery-poster'
import { GALLERY_PAGE } from './gallery.fixture'

/** Open Sessions whose rows run long (#970). */
const LONG_SESSIONS = [
  {
    id: '2026-11-20-a',
    date: '2026-11-20',
    others: ['Quim', 'Rosa', 'Iara', 'Teo', 'Bruno'],
  },
  { id: '2026-11-18-b', date: '2026-11-18', others: ['Iara'] },
]

const film = GALLERY_PAGE.films[0]!

const meta = {
  component: GalleryPoster,
  args: { film, n: 1, mark: null, list: null, onSeen: fn(), onList: fn() },
  decorators: [
    (Story) => (
      <ul aria-label="Filmes" className="w-[160px] p-lg">
        <li>
          <Story />
        </li>
      </ul>
    ),
  ],
} satisfies Meta<typeof GalleryPoster>

export default meta

type Story = StoryObj<typeof meta>

/** Under the Nota prevista order (#1702): "previsto 8,5 · 80%" under the
 * year, in place of the IMDb (#1703). */
export const Predicted: Story = {
  args: { film: { ...film, predicted: { value: 8.5, confidence: 0.8 } } },
  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getAllByRole('link')[0]!
    await expect(link).toHaveTextContent('previsto 8,5 · 80%')
    await expect(link).toHaveTextContent(
      'previsto 8,5 para você, 80% de confiança',
    )
    await expect(link).not.toHaveTextContent('IMDb')
  },
}

/** Not seen: the tape, "Já vi" and the "…" menu. */
export const Idle: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.click(
      page.getByRole('button', { name: 'Já vi Pequenos Milagres' }),
    )
    await expect(args.onSeen).toHaveBeenCalled()
    await userEvent.click(page.getByText('Mais ações'))
    await expect(
      page.getByRole('link', { name: 'Abrir a página do filme' }),
    ).toHaveAttribute('href', '/filme/tt9000601')
  },
}

/** Its strip open at the foot of the screen. */
export const StripOpen: Story = {
  args: { open: true },
  render: (args) => (
    <>
      <GalleryPoster {...args} />
      <SeenSheet
        film={args.film}
        mark={null}
        refused={null}
        onSay={fn()}
        onClose={fn()}
      />
    </>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('dialog', { name: 'Nota de Pequenos Milagres' }),
    ).toBeVisible()
    // Seen is said with a Nota (#1542).
    await expect(
      page.queryByRole('button', { name: 'Já vi, mas reveria' }),
    ).toBeNull()
  },
}

/** Just rated 8: the stamp, and Desfazer. */
export const Rated: Story = {
  args: { mark: 8, onUndo: fn() },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // The sticker comes in from transparent (`animate-stick`).
    await expect(page.getByText('Já vi · 8 de 10')).toBeInTheDocument()
    await expect(page.getByRole('button', { name: 'Desfazer' })).toBeVisible()
  },
}

/** Seen without a Nota. */
export const SeenWithoutNota: Story = {
  args: { mark: 'seen' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Já vi', { selector: 'span' }),
    ).toBeInTheDocument()
  },
}

const menu = async (canvasElement: HTMLElement) => {
  const page = within(canvasElement)
  await userEvent.click(page.getByText('Mais ações'))
  return page
}

/** "Quero ver" off (#566): the bookmark beside Já vi, out of the "…" menu
 * (#1043). */
export const WantToWatchOff: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    const toggle = page.getByRole('button', { name: 'Quero ver' })
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(toggle)
    await expect(args.onList).toHaveBeenCalled()
    await expect(page.queryByText('Na minha lista')).toBeNull()
  },
}

/** On her Lista do filmes: the toggle on, its filled bookmark the only
 * mark of the list (#1651), no seal on the poster. */
export const WantToWatchOn: Story = {
  args: { list: 'filmes' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Na minha lista')).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Quero ver' }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

/** Only on her imported Letterboxd list: no toggle, the service to remove
 * it at. */
export const WantToWatchImported: Story = {
  args: { list: 'Letterboxd' },
  play: async ({ canvasElement }) => {
    const page = await menu(canvasElement)
    await expect(page.getByText('Na minha lista')).toBeVisible()
    await expect(page.getByText('Na sua lista do Letterboxd')).toBeVisible()
    await expect(
      page.getByText('Para tirar, tire no Letterboxd.'),
    ).toBeVisible()
    await expect(page.queryByRole('button', { name: 'Quero ver' })).toBeNull()
  },
}

/** The grid as the Galeria lays it, the first poster's menu open with
 * long Sessão rows (#970): the menu stays in the window, nothing scrolls
 * sideways, and its rows start at one edge. */
export const MenuInTheGrid: Story = {
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-[720px] px-2xl">
        <Story />
      </div>
    ),
  ],
  render: (args) => (
    <ul
      aria-label="Filmes"
      className="relative grid grid-cols-3 gap-x-lg gap-y-xl min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
    >
      {GALLERY_PAGE.films.slice(0, 5).map((film, i) => (
        <li key={film.id} className="min-w-0">
          <GalleryPoster
            {...args}
            film={film}
            n={i + 1}
            nominate={{ sessions: LONG_SESSIONS, onNominate: fn() }}
          />
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const summary = within(canvasElement).getAllByText('Mais ações')[0]!
    await userEvent.click(summary)
    const page = within(summary.closest('details')!)
    const open = page.getByRole('link', { name: 'Abrir a página do filme' })
    const menu = open.parentElement!
    const box = menu.getBoundingClientRect()
    await expect(box.left).toBeGreaterThanOrEqual(0)
    await expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    )
    const row = page.getByRole('button', { name: /^Sessão de sex, 20 nov/ })
    await expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(
      box.right,
    )
    // "Abrir a página do filme" starts where the Sessão rows do.
    await expect(open.getBoundingClientRect().left).toBe(
      row.getBoundingClientRect().left,
    )
    // A row that acted closes the menu (#1043).
    await userEvent.click(row)
    await expect(summary.closest('details')).not.toHaveAttribute('open')
  },
}
