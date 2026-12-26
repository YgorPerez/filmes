import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { ALL, CAIO, IARA, LONG } from './title-writeups.fixture'
import { TitleWriteups, type LoadWriteups } from './title-writeups'

// Resenhas on a title's page (#3832): several, one, a Spoiler, a long one,
// the rest on demand, and a visitor's, who gives no Curtida. With none, the
// page has no section (`Screens/Filme`).

const meta = {
  title: 'Title page/Resenhas',
  component: TitleWriteups,
  decorators: [dark],
  args: {
    id: 'tt9000101',
    writeups: { total: 3, canReact: true, items: [IARA, CAIO, LONG] },
  },
} satisfies Meta<typeof TitleWriteups>
export default meta
type Story = StoryObj<typeof meta>

export const Several: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'Ler a Resenha inteira de Dora' }),
    ).toHaveAttribute('href', '/u/dora/historico/f-dora')
    await expect(canvas.getByRole('link', { name: 'Iara' })).toHaveAttribute(
      'href',
      '/u/iara',
    )
    await expect(
      canvas.queryByRole('button', { name: /^Ver todas/ }),
    ).toBeNull()
  },
}

export const One: Story = {
  args: { writeups: { total: 1, canReact: true, items: [IARA] } },
}

/** Closed until she asks. */
export const Spoiler: Story = {
  args: { writeups: { total: 1, canReact: true, items: [CAIO] } },
  play: async ({ canvas, userEvent }) => {
    const text = canvas.getByText('O faroleiro nunca existiu.')
    await expect(text).not.toBeVisible()
    await userEvent.click(canvas.getByText('Mostrar spoiler'))
    await expect(text).toBeVisible()
  },
}

export const Long: Story = {
  args: { writeups: { total: 1, canReact: true, items: [LONG] } },
}

/** The first three, then all of them, and the focus on the first new one. */
export const OnDemand: Story = {
  args: {
    writeups: { total: 6, canReact: true, items: ALL.slice(0, 3) },
    load: fn<LoadWriteups>(async () => ({
      total: 6,
      canReact: true,
      items: ALL,
      next: null,
    })),
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.queryByText('Elis')).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ver todas as 6' }),
    )
    const elis = await canvas.findByRole('link', { name: 'Elis' })
    await expect(args.load).toHaveBeenCalledWith('tt9000101', undefined)
    await expect(elis).toHaveFocus()
    await expect(canvas.getAllByRole('listitem')).toHaveLength(6)
    await expect(
      canvas.queryByRole('button', { name: /^Ver todas/ }),
    ).toBeNull()
  },
}

/** The read that failed says so and is asked again. */
export const OnDemandFailed: Story = {
  args: {
    writeups: { total: 6, canReact: true, items: ALL.slice(0, 3) },
    load: async () => null,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ver todas as 6' }),
    )
    await expect(
      await canvas.findByText('Não deu para trazer mais.'),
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
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', { name: /Curtir/ })).toBeNull()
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
