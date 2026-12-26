import type { ProfileChangeError } from '@filmes/finder/profile-menu-words'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { MENU_ROW } from './button-class'
import { ProfileMenu } from './profile-menu'
import { ProfileMenuPanel } from './profile-menu-panel'
import type { MenuFace, ProfileMenuProps } from './profile-menu-props'
import { light } from './theme-decorators'
import { WatcherFace } from './watcher-face'

// Her face in the bar and the menu it opens (#3674), and the same faces in a page, as a phone's Você has them (#3685).
// Each story opens the menu, as she does.

const face = (
  person: string,
  name: string,
  color: number,
  more: Partial<MenuFace> = {},
): MenuFace => ({
  person,
  name,
  avatar: { initial: name[0]!, color },
  ...more,
})
const BRUNO = face('bruno', 'Bruno', 1)
const IARA = face('iara', 'Iara', 2, { pin: true })
const CAIO = face('caio', 'Caio', 3, { child: { age: 9, maxRating: '10' } })
/** No story leaves its page: every change is refused, and the e2e
 * (`shared.e2e.ts`) opens the profiles. */
const refuses = (error: ProfileChangeError, wait?: number) =>
  fn<ProfileMenuProps['change']>(async () => ({ error, wait }))
const casa = (faces: readonly MenuFace[], name = 'Casa do Bruno') => ({
  id: name,
  name,
  faces,
})

const meta = {
  title: 'Design system/ProfileMenu',
  component: ProfileMenu,
  parameters: { axe: true, tapTargets: true },
  decorators: [
    (Story, { parameters }) =>
      parameters.inPage ? (
        <Story />
      ) : (
        <div className="min-h-110">
          <header className="flex min-h-14 items-center justify-between bg-raised px-gutter font-ui text-fg">
            <span className="text-title-s">Finder</span>
            <Story />
          </header>
        </div>
      ),
    light,
  ],
  args: {
    households: [casa([BRUNO, IARA, CAIO])],
    viewers: [BRUNO],
    change: refuses('falha'),
    pickerHref: '#perfis',
    groupHref: '#grupo',
    inviteHref: '#casa',
    children: (
      <a href="#perfil" className={MENU_ROW}>
        Editar perfil
      </a>
    ),
  },
} satisfies Meta<typeof ProfileMenu>

export default meta
type Story = StoryObj<typeof meta>

/** Opens the menu by its face; what is in it. */
async function open(canvasElement: HTMLElement, name: string) {
  const trigger = within(canvasElement).getByRole('button', { name })
  await userEvent.click(trigger)
  const menu = await within(canvasElement.ownerDocument.body).findByRole(
    'dialog',
    { name: /assistindo$|^Quem vai assistir\?$/ },
  )
  await waitFor(() => expect(menu).toBeVisible())
  return within(menu)
}

/** One in use, one with a PIN, a child. Esc closes back onto the face. */
export const Several: Story = {
  play: async ({ args, canvasElement }) => {
    const label = 'Perfil de Bruno, trocar perfil'
    const menu = await open(canvasElement, label)
    await expect(
      await menu.findByRole('button', { name: 'Bruno , em uso' }),
    ).toHaveAttribute('aria-current', 'true')
    await expect(
      menu.getByRole('link', { name: 'Assistir em grupo' }),
    ).toHaveAttribute('href', '#grupo')
    await expect(
      menu.queryByRole('link', { name: /^Adicionar alguém à Casa/ }),
    ).toBeNull()
    await expect(menu.queryByText('Casa do Bruno')).toBeNull()
    await userEvent.keyboard('{Escape}')
    const trigger = within(canvasElement).getByRole('button', { name: label })
    await waitFor(() => expect(trigger).toHaveFocus())
    const again = await open(canvasElement, label)
    await userEvent.click(await again.findByRole('button', { name: /^Caio/ }))
    await expect(args.change).toHaveBeenCalledWith(
      expect.objectContaining({ person: 'caio' }),
      undefined,
    )
    await expect(await again.findByRole('alert')).toHaveTextContent(
      'Não deu para trocar de perfil agora. Tente de novo.',
    )
  },
}

/** The PIN is typed in the menu: wrong, it says so and waits for another;
 * she may give up, and the faces come back. */
export const Pin: Story = {
  args: {
    change: refuses('pin'),
  },
  play: async ({ args, canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    const iara = { name: /^Iara/ }
    await userEvent.click(await menu.findByRole('button', iara))
    await waitFor(() =>
      expect(menu.getByLabelText('PIN de Iara')).toHaveFocus(),
    )
    await userEvent.click(menu.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(menu.getByRole('button', iara)).toHaveFocus())
    await expect(args.change).not.toHaveBeenCalled()

    await userEvent.click(menu.getByRole('button', iara))
    await expect(
      menu.queryByRole('link', { name: 'Ver todos os perfis' }),
    ).toBeNull()
    await userEvent.type(menu.getByLabelText('PIN de Iara'), '0000{Enter}')
    await expect(
      await menu.findByText('Confira o PIN e tente de novo.'),
    ).toBeVisible()
    // Hers may be gone since this page came (#3671).
    await expect(
      menu.getByRole('link', { name: 'Ver todos os perfis' }),
    ).toHaveAttribute('href', '#perfis')
    const field = menu.getByLabelText('PIN de Iara')
    await waitFor(() => expect(field).toHaveFocus())
    await expect(field).toHaveValue('')
    await userEvent.type(field, '0482{Enter}')
    await waitFor(() =>
      expect(args.change).toHaveBeenLastCalledWith(
        expect.objectContaining({ person: 'iara' }),
        '0482',
      ),
    )
  },
}

/** While the server checks it: the button says so, and the PIN stays. */
export const PinOnItsWay: Story = {
  args: { change: fn<ProfileMenuProps['change']>(() => new Promise(() => {})) },
  play: async ({ args, canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await userEvent.click(await menu.findByRole('button', { name: /^Iara/ }))
    await userEvent.type(menu.getByLabelText('PIN de Iara'), '0482{Enter}')
    const button = await menu.findByRole('button', { name: 'Desbloqueando…' })
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(menu.getByText('Desbloquear')).toBeVisible()
    await expect(menu.getByLabelText('PIN de Iara')).toHaveValue('0482')
    await expect(button).toBeDisabled()
    await userEvent.type(menu.getByLabelText('PIN de Iara'), '{Enter}')
    await expect(args.change).toHaveBeenCalledTimes(1)
  },
}

/** Too many PINs: how long (#3675), and nothing of a
 * Conta that is not hers. */
export const PinRefused: Story = {
  args: { change: refuses('limite', 3601) },
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await userEvent.click(await menu.findByRole('button', { name: /^Iara/ }))
    await userEvent.type(menu.getByLabelText('PIN de Iara'), '0000{Enter}')
    await expect(
      await menu.findByText('Muitas tentativas. Tente de novo em 2 horas.'),
    ).toBeVisible()
    // Hers is still there: only the wait opens it.
    await expect(
      menu.queryByRole('link', { name: 'Ver todos os perfis' }),
    ).toBeNull()
    const alert = menu.getByRole('alert')
    await expect(alert.scrollWidth).toBeLessThanOrEqual(alert.clientWidth)
  },
}

/** Everyone of the group is marked, and a tap on one goes on alone. */
export const Group: Story = {
  args: { viewers: [BRUNO, CAIO] },
  play: async ({ args, canvasElement }) => {
    const menu = await open(
      canvasElement,
      'Perfil de Bruno e Caio, trocar perfil',
    )
    const caio = await menu.findByRole('button', { name: /^Caio/ })
    await expect(caio).toHaveAttribute('aria-current', 'true')
    await userEvent.click(menu.getByRole('button', { name: /^Bruno/ }))
    await expect(args.change).toHaveBeenCalledWith(
      expect.objectContaining({ person: 'bruno' }),
      undefined,
    )
  },
}

/** Alone in the Casa: the way to a second face, and no group. */
export const Alone: Story = {
  args: { households: [casa([BRUNO])] },
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await expect(
      await menu.findByRole('link', {
        name: /^Adicionar alguém à Casa.*Cada pessoa assiste com o próprio perfil$/,
      }),
    ).toHaveAttribute('href', '#casa')
    await expect(
      menu.queryByRole('link', { name: 'Assistir em grupo' }),
    ).toBeNull()
  },
}

/** More than one Casa: each under its name. */
export const SeveralHouseholds: Story = {
  args: {
    households: [
      casa([BRUNO, IARA]),
      casa(
        [CAIO, face('vera', 'Vera Lúcia de Albuquerque', 4)],
        'Casa da Vera',
      ),
    ],
  },
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await expect(
      within(
        await menu.findByRole('region', { name: 'Casa da Vera' }),
      ).getAllByRole('button'),
    ).toHaveLength(2)
    await expect(
      menu.getByRole('heading', { name: 'Casa do Bruno' }),
    ).toBeVisible()
  },
}

/** On the picker: nobody is chosen, and only the rows show. */
export const NobodyYet: Story = {
  args: { households: [], viewers: [] },
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Escolher perfil')
    await expect(
      await menu.findByRole('link', { name: 'Editar perfil' }),
    ).toBeVisible()
    await expect(
      menu.queryByRole('link', { name: 'Assistir em grupo' }),
    ).toBeNull()
  },
}

/** On the signed-in site the faces are read on the first press (#3678). */
const reading = (load: NonNullable<ProfileMenuProps['load']>) =>
  ({
    args: {
      load,
      households: [],
      groupHref: undefined,
      createHref: '#nova',
      forgotHref: '#esqueci',
      children: undefined,
    },
    decorators: [
      (Story) => (
        <QueryClientProvider
          client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <Story />
        </QueryClientProvider>
      ),
    ],
  }) satisfies Story

export const FacesOnTheirWay: Story = {
  ...reading(() => new Promise(() => {})),
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await expect(await menu.findByRole('status')).toHaveTextContent(
      'Lendo os perfis…',
    )
  },
}

let failed = false
/** It says so, and reads them again. */
export const FacesNotRead: Story = {
  ...reading(async () => {
    failed = !failed
    if (failed) throw new Error('not read')
    return { households: [casa([BRUNO, IARA])] }
  }),
  beforeEach: () => {
    failed = false
  },
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await userEvent.click(
      await menu.findByRole('button', { name: 'Tentar de novo' }),
    )
    await expect(
      await menu.findByRole('button', { name: /^Iara/ }),
    ).toBeVisible()
  },
}

/** In no Casa: the way to create one, and nothing else. */
export const NoHousehold: Story = {
  ...reading(async () => ({ households: [] })),
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await expect(
      await menu.findByRole('link', { name: 'Criar uma Casa' }),
    ).toHaveAttribute('href', '#nova')
    await expect(menu.getAllByRole('link')).toHaveLength(1)
  },
}

/** Alone in two Casas, she is one person: the invite, and no group. */
export const AloneInTwo: Story = {
  ...reading(async () => ({
    households: [casa([BRUNO], 'Casa do Bruno'), casa([BRUNO], 'Praia')],
    inviteHref: '#casa',
  })),
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await expect(
      await menu.findByRole('link', { name: /^Adicionar alguém à Casa/ }),
    ).toHaveAttribute('href', '#casa')
    await expect(menu.getByRole('heading', { name: 'Praia' })).toBeVisible()
  },
}

const locked = reading(async () => ({
  households: [casa([BRUNO, { ...IARA, pin: false, own: true }])],
}))
/** Back to her own: her PIN, or her Google. A PIN she set since the faces came
 * is asked for too. */
export const BackToHerOwn: Story = {
  ...locked,
  args: { ...locked.args, change: refuses('pin') },
  play: async ({ args, canvasElement }) => {
    const menu = await open(canvasElement, 'Perfil de Bruno, trocar perfil')
    await userEvent.click(await menu.findByRole('button', { name: /^Iara/ }))
    await expect(await menu.findByLabelText('PIN de Iara')).toBeVisible()
    await expect(args.change).toHaveBeenCalledTimes(1)
    await expect(menu.queryByRole('alert')).toBeNull()
    await expect(
      menu.getByRole('button', { name: 'Esqueci o PIN' }),
    ).toHaveAttribute('formaction', '#esqueci')
  },
}

/** What the menu holds, on its own: long names and one with no Avatar. */
export const Panel: Story = {
  render: (args) => (
    <div className="w-72">
      <ProfileMenuPanel {...args} close={() => {}} focus={false} />
    </div>
  ),
  args: {
    households: [
      casa([BRUNO, IARA, CAIO, face('vera', 'Maria Aparecida Conceição', 4)]),
    ],
  },
}

/** What the page shows with "Quem está assistindo" (#3685): the faces of a
 * Casa in one line that scrolls sideways. */
const inPage = {
  render: (args) => (
    <main className="bg-canvas px-gutter py-6 font-ui text-fg">
      <ProfileMenuPanel across {...args} close={() => {}} focus={false} />
    </main>
  ),
  args: { children: undefined },
  parameters: { inPage: true },
} satisfies Story

/** Whoever watches is in sight from the start; a PIN is typed in the page,
 * and giving up brings the faces back. */
export const InAPage: Story = {
  ...inPage,
  args: {
    ...inPage.args,
    viewers: [CAIO],
    households: [
      casa([
        BRUNO,
        IARA,
        face('vera', 'Maria Aparecida Conceição', 4),
        face('teo', 'Teo', 5),
        face('nina', 'Nina', 6),
        CAIO,
      ]),
    ],
    change: refuses('pin'),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const caio = page.getByRole('button', { name: /^Caio.*em uso/ })
    const line = caio.closest('ul')!
    await expect(caio.getBoundingClientRect().right).toBeLessThanOrEqual(
      Math.ceil(line.getBoundingClientRect().right),
    )
    const tops = Array.from(line.children, (item) =>
      Math.round(item.getBoundingClientRect().top),
    )
    await expect(new Set(tops).size).toBe(1)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    )
    await expect(
      page.getByRole('link', { name: 'Assistir em grupo' }),
    ).toHaveAttribute('href', '#grupo')

    await userEvent.click(page.getByRole('button', { name: /^Iara/ }))
    const field = page.getByLabelText('PIN de Iara')
    await waitFor(() => expect(field).toHaveFocus())
    await userEvent.type(field, '0000{Enter}')
    await expect(
      await page.findByText('Confira o PIN e tente de novo.'),
    ).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() =>
      expect(page.getByRole('button', { name: /^Iara/ })).toHaveFocus(),
    )
  },
}

/** A group: each one is marked. */
export const InAPageGroup: Story = {
  ...inPage,
  args: { ...inPage.args, viewers: [BRUNO, CAIO] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getAllByRole('button', { name: /em uso/ }),
    ).toHaveLength(2)
  },
}

/** In no Casa: hers alone, and the way to create one. */
export const InAPageNoHousehold: Story = {
  ...inPage,
  args: {
    ...inPage.args,
    households: [],
    groupHref: undefined,
    inviteHref: undefined,
    createHref: '#nova',
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('button', { name: /^Bruno/ })).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Criar uma Casa' }),
    ).toHaveAttribute('href', '#nova')
  },
}

/** Her face in each size, and one with no Avatar. */
export const Faces: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <WatcherFace tab face={BRUNO} />
      <WatcherFace bar face={BRUNO} />
      <WatcherFace face={BRUNO} />
      <WatcherFace face={{ person: 'teo', name: 'Teo' }} />
    </div>
  ),
}
