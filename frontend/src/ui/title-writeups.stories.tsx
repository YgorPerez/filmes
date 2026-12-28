import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, screen, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { ALL, CAIO, IARA, LONG } from './title-writeups.fixture'
import { TitleWriteups, type LoadWriteups } from './title-writeups'

// Resenhas do Finder on a title's page (#3832, #4536): the rail, one whole in its sheet, a Spoiler, all of them in the
// sheet of "Ver tudo", and a visitor's, who gives no Curtida. With none, the page has no section (`Screens/Filme`).

const meta = {
  title: 'Title page/Resenhas',
  component: TitleWriteups,
  decorators: [dark],
  parameters: { axe: true, tapTargets: true },
  args: {
    id: 'tt9000101',
    writeups: { total: 3, canReact: true, items: [IARA, CAIO, LONG] },
  },
} satisfies Meta<typeof TitleWriteups>
export default meta
type Story = StoryObj<typeof meta>
type Play = Parameters<NonNullable<Story['play']>>[0]

/** Opens the card of `author`; the whole one is in the sheet. */
const open = async ({ canvas, userEvent }: Play, author: string) => {
  await userEvent.click(
    await canvas.findByRole('button', { name: new RegExp(author) }),
  )
  return within(
    await screen.findByRole('dialog', { name: `Resenha de ${author}` }),
  )
}

/** The cards say the stars in words, and one with no Nota has none. */
export const Several: Story = {
  play: async ({ canvas }) => {
    const [iara, caio] = canvas
      .getAllByRole('button', { name: /viu|reviu/ })
      .map((card) => within(card))
    await expect(
      iara!.getByRole('img', { name: '4,5 de 5 estrelas' }),
    ).toBeVisible()
    await expect(caio!.queryByRole('img')).toBeNull()
    await expect(canvas.queryByRole('button', { name: /^Ver tudo/ })).toBeNull()
  },
}

export const One: Story = {
  args: { writeups: { total: 1, canReact: true, items: [IARA] } },
}

/** Whole in the sheet, with her Perfil, the Curtida and its own page. */
export const Whole: Story = {
  args: { writeups: { total: 1, canReact: true, items: [LONG] } },
  play: async (play) => {
    await expect(document.body.innerHTML).not.toContain('dormido no meio')
    const sheet = await open(play, 'Dora')
    await expect(sheet.getByText(/dormido no meio\.$/)).toBeVisible()
    await expect(sheet.getByRole('link', { name: 'Dora' })).toHaveAttribute(
      'href',
      '/u/dora',
    )
    await expect(
      sheet.getByRole('link', { name: 'Abrir a Resenha de Dora' }),
    ).toHaveAttribute('href', '/u/dora/historico/f-dora')
    await sheet.findByRole('button', { name: /^Curtir/ })
    await play.userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await waitFor(() =>
      expect(play.canvas.getByRole('button', { name: /Dora/ })).toHaveFocus(),
    )
  },
}

/** Not in the page until she taps the card. */
export const Spoiler: Story = {
  args: { writeups: { total: 1, canReact: true, items: [CAIO] } },
  play: async (play) => {
    await expect(play.canvas.getByText('Tem spoiler')).toBeVisible()
    await expect(document.body.innerHTML).not.toContain('nunca existiu')
    const sheet = await open(play, 'Caio')
    await expect(sheet.getByText('O faroleiro nunca existiu.')).toBeVisible()
  },
}

const page: LoadWriteups = async (_, cursor) =>
  cursor
    ? { total: 6, canReact: true, items: ALL.slice(4), next: null }
    : { total: 6, canReact: true, items: ALL.slice(0, 4), next: 'mais' }

/** "Ver tudo" asks for them, a page at a time: a Spoiler stays closed, and the
 * focus goes on to the first one that came. */
export const All: Story = {
  args: {
    writeups: { total: 6, canReact: true, items: ALL.slice(0, 3) },
    load: fn(page),
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(args.load).not.toHaveBeenCalled()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ver tudo: Resenhas do Finder' }),
    )
    const sheet = within(
      await screen.findByRole('dialog', { name: 'Resenhas do Finder' }),
    )
    await sheet.findByRole('link', { name: 'Elis' })
    await expect(sheet.queryByText('O faroleiro nunca existiu.')).toBeNull()
    await userEvent.click(
      sheet.getByRole('button', { name: 'Mostrar spoiler' }),
    )
    await expect(sheet.getByText('O faroleiro nunca existiu.')).toHaveFocus()
    await userEvent.click(sheet.getByRole('button', { name: 'Carregar mais' }))
    await waitFor(() =>
      expect(sheet.getByRole('link', { name: 'Gil' })).toHaveFocus(),
    )
    await expect(sheet.getAllByRole('listitem')).toHaveLength(6)
    await expect(args.load).toHaveBeenLastCalledWith('tt9000101', 'mais')
    await expect(
      sheet.queryByRole('button', { name: 'Carregar mais' }),
    ).toBeNull()
  },
}

/** The read that failed says so and is asked again. */
export const AllFailed: Story = {
  args: {
    writeups: { total: 6, canReact: true, items: ALL.slice(0, 3) },
    load: async () => null,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ver tudo: Resenhas do Finder' }),
    )
    await screen.findByText('Não deu para trazer mais.')
    await expect(
      screen.getByRole('button', { name: 'Ver todas as 6' }),
    ).toBeVisible()
  },
}

/** A visitor reads the counts, with nothing to press but the way there. */
export const Visitor: Story = {
  args: {
    writeups: {
      total: 2,
      canReact: false,
      items: [IARA, CAIO].map((item) => ({
        ...item,
        counts: { hearts: 3, comments: 1 },
      })),
    },
  },
  play: async (play) => {
    const sheet = await open(play, 'Iara')
    await expect(sheet.getByText('3 curtidas')).toBeInTheDocument()
    await expect(sheet.queryByRole('button', { name: /Curtir/ })).toBeNull()
  },
}

/** An Oculto one: its author and the admins alone see it, with the notice. */
export const Hidden: Story = {
  args: {
    writeups: {
      total: 1,
      canReact: true,
      items: [{ ...IARA, hidden: { on: '2026-11-20', reason: 'spam' } }],
    },
  },
}
