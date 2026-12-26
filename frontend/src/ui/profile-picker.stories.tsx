import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import type { MenuFace, ProfileMenuProps } from './ds/profile-menu-props'
import { OutsideShell } from './outside-shell'
import { BackToOwn, WhoWatches } from './profile-picker'
import { onScreen } from './screens/screen.fixture'

// Signed in with nobody's profile open, and a page of who signed in asked for in someone else's (#3678).

const face = (
  person: string,
  name: string,
  color: number,
  more: Partial<MenuFace> = {},
): MenuFace => ({ person, name, avatar: { initial: name[0]!, color }, ...more })
const VERA = face('vera', 'Vera', 1, { own: true, pin: true })
const BRUNO = face('bruno', 'Bruno', 2)
const IARA = face('iara', 'Iara', 3, { pin: true })
const casa = (id: string, faces: MenuFace[]) => ({ id, name: id, faces })
const refuses = () =>
  fn<ProfileMenuProps['change']>(async () => ({ error: 'pin' }))

export default {
  title: 'Outside/Profile picker',
  component: WhoWatches,
  ...onScreen('/voltar', 'none'),
  parameters: { axe: true, tapTargets: true, layout: 'fullscreen' },
  render: (args) => (
    <OutsideShell>
      <WhoWatches {...args} />
    </OutsideShell>
  ),
  args: {
    load: async () => ({
      own: VERA,
      households: [casa('Casa do Bruno', [BRUNO, IARA, VERA])],
    }),
    change: refuses(),
  },
} satisfies Meta<typeof WhoWatches>

type Story = StoryObj<typeof WhoWatches>

/** Her own asks for the PIN, which only she resets; Sair is always there. */
export const Closed: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
    await userEvent.click(await page.findByRole('button', { name: /^Iara/ }))
    await expect(page.queryByText('Esqueci o PIN')).toBeNull()
    await userEvent.click(page.getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(page.getByRole('button', { name: /^Vera/ }))
    const forgot = page.getByRole('button', { name: 'Esqueci o PIN' })
    await expect(forgot).toHaveAttribute('formaction', '/auth/pin')
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  },
}

/** In no Casa, only hers. */
export const NoHousehold: Story = {
  args: { load: async () => ({ own: VERA, households: [] }) },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('button', { name: /^Vera/ }),
    ).toBeVisible()
    await expect(page.queryByRole('heading', { level: 3 })).toBeNull()
  },
}

export const OtherGoogle: Story = { args: { refusal: 'conta' } }

/** A link of an Aviso, in Iara's profile. */
export const BackFirst: Story = {
  render: ({ load, change }) => (
    <OutsideShell>
      <BackToOwn name="Iara" load={load} change={change} />
    </OutsideShell>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('button', { name: /^Vera/ }),
    ).toBeVisible()
    await expect(page.queryByRole('button', { name: /^Iara/ })).toBeNull()
    await expect(
      page.getByRole('link', { name: 'Continuar no perfil de Iara' }),
    ).toHaveAttribute('href', '/')
  },
}
