// "Queremos ver" (#502): the pill of a Cartaz card, one per Casa of the
// Dono, pressed while the film is on that Casa's list; the film sheet's,
// for a Presente of the Session's Casa, on the dark sheet.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { WANTED_COPY } from './household-list.copy'
import { CASA_LIST, VOLEI_LIST } from './household-list.fixture'
import { WantedToggle } from './household-list-toggle'

const meta = {
  component: WantedToggle,
  args: { lists: [CASA_LIST], film: 'tt9000302', back: '/sessoes/x' },
} satisfies Meta<typeof WantedToggle>

export default meta

type Story = StoryObj<typeof meta>

export const Off: Story = {
  play: async ({ canvasElement }) => {
    const pill = within(canvasElement).getByRole('button', {
      name: WANTED_COPY.toggleLabel('Casa do Bruno', false),
    })
    await expect(pill).toHaveAttribute('aria-pressed', 'false')
    await expect(pill.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
  },
}

export const On: Story = {
  args: { film: 'tt9000301' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: WANTED_COPY.toggleLabel('Casa do Bruno', true),
      }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

/** A Dono in two Casas, on a Cartaz of no Casa: one pill each. */
export const TwoCasas: Story = { args: { lists: [CASA_LIST, VOLEI_LIST] } }

/** The film sheet of the Link da Sessão, dark. */
export const OnTheSheet: Story = {
  args: {
    link: { session: 's', token: 'k', person: 'teo' },
    className: 'justify-center',
  },
  decorators: [
    (Story) => (
      <div data-theme="dark" className="bg-case p-xl text-case-ink">
        <Story />
      </div>
    ),
  ],
}
