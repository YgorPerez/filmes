import {
  SAGAS_OF_FAROL,
  SHORT_SAGA,
} from '../../../packages/finder/story-sagas'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, screen, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FilmSagas } from './film-sagas'

// "Sagas e coleções" (#4535): the rail opens at this title, each chip opens another, and "Ver tudo" has the saga in a
// grid. The app's are in `packages/finder/title-sagas.stories.tsx`.

const meta = {
  title: 'Title page/Sagas',
  component: FilmSagas,
  decorators: [dark],
  args: { film: 'tt9000101', sagas: SAGAS_OF_FAROL },
  parameters: { axe: true },
} satisfies Meta<typeof FilmSagas>
export default meta
type Story = StoryObj<typeof meta>

export const Many: Story = {
  play: async ({ canvas, userEvent }) => {
    const section = canvas.getByRole('region', { name: 'Sagas e coleções' })
    await expect(section).toHaveAttribute('id', 'sagas')
    const opensAt = (place: string) =>
      waitFor(() => {
        const card = canvas.getByText(place).getBoundingClientRect()
        const { left, right } = section.getBoundingClientRect()
        return expect(card.left >= left && card.right <= right).toBe(true)
      })
    await opensAt('2 · Este')
    await expect(
      canvas.getByRole('link', { name: /^1, Cais \(2008\), .*Já vi/ }),
    ).toHaveAttribute('href', '/filme/tt9000301')
    const chip = canvas.getByRole('button', {
      name: 'Universo das Ilhas do Norte',
    })
    await userEvent.click(chip)
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await opensAt('21 · Este')
    // The browser asks for a poster as it comes near.
    for (const poster of section.querySelectorAll('img'))
      await expect(poster).toHaveAttribute('loading', 'lazy')
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ver tudo: Sagas e coleções' }),
    )
    const sheet = within(await screen.findByRole('dialog'))
    await expect(
      sheet.getByRole('heading', { name: 'Universo das Ilhas do Norte' }),
    ).toBeVisible()
    await expect(sheet.getAllByRole('listitem')).toHaveLength(42)
    await userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
  },
}

/** One saga: its name, and no chips. This title leads nowhere. */
export const One: Story = {
  args: { sagas: [SHORT_SAGA] },
  play: async ({ canvas }) => {
    const section = within(
      canvas.getByRole('region', { name: 'Trilogia da Maré' }),
    )
    await expect(section.queryByRole('group')).toBeNull()
    await expect(section.getAllByRole('link')).toHaveLength(2)
    await expect(
      section.getByText(/este título$/).parentElement,
    ).toHaveAttribute('aria-current', 'page')
    // Every card's words fit in the rail's height.
    for (const card of canvas.getAllByRole('listitem')) {
      const box = card.firstElementChild as HTMLElement
      await expect(box.scrollHeight).toBeLessThanOrEqual(box.clientHeight)
    }
  },
}

export const None: Story = {
  args: { sagas: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('region')).toBeNull()
  },
}
