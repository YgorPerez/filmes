import type { ReactNode } from 'react'
import {
  DEEPL_STATUS,
  OPEN_SUBTITLES,
  type ServiceStatuses,
} from '@filmes/finder/administration'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useQueryClient } from '@tanstack/react-query'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { HouseholdScreen } from '../household'
import {
  CONFIGURED_HOUSEHOLD,
  DEFAULT_CHOICES,
  HOUSEHOLD,
} from './household-samples.fixture'
import { HOUSEHOLD_STATS } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/casas/casa-do-bruno`, the Casa do Bruno's page (#487): who is in it and
// what it has (#2988), and its Ajustes técnicos (`?ajustes=tecnicos`).

export default {
  title: 'Screens/Casa',
  component: HouseholdScreen,
  ...onScreen('/casas/casa-do-bruno'),
  args: {
    household: CONFIGURED_HOUSEHOLD,
    self: STORY_OWNER.person,
    defaults: { choices: DEFAULT_CHOICES },
    stats: HOUSEHOLD_STATS,
  },
} satisfies Meta<typeof HouseholdScreen>

type Story = StoryObj<typeof HouseholdScreen>

const part = (canvas: HTMLElement, name: string) =>
  within(within(canvas).getByRole('region', { name }))

const isOpen = (canvas: HTMLElement, name: string) =>
  within(canvas)
    .getByRole('region', { name })
    .querySelector('details')!
    .hasAttribute('open')

/** People, services and films first, and nothing technical. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    const collection = part(canvasElement, 'Coleção')
    await expect(
      collection.getByRole('link', { name: 'O Farol (2019)' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(isOpen(canvasElement, 'Coleção')).toBe(false)
    await expect(canvasElement).not.toHaveTextContent(
      /debrid|DeepL|OpenSubtitles|TorBox|chave|identificador/i,
    )
    await expect(
      within(canvasElement).getByRole('link', { name: /^Ajustes técnicos/ }),
    ).toHaveTextContent('5 ligados')
  },
}

/** A profile opened by someone who is not in this Casa (#3677): what is on it
 * and nothing of how it is set up. */
export const SettingsClosed: Story = {
  args: { household: { ...HOUSEHOLD, closed: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('region', { name: 'Coleção' })).toBeVisible()
    await expect(canvas.getByText(/^Os ajustes desta Casa/)).toBeVisible()
    await expect(canvas.queryByText('Pôr ou tirar pessoas')).toBeNull()
    await expect(canvas.queryByRole('region', { name: 'Padrões' })).toBeNull()
    await expect(
      canvas.queryByRole('link', { name: /^Ajustes técnicos/ }),
    ).toBeNull()
  },
}

/** In a profile opened by someone else of the Casa (#3671): the rest of the
 * settings, and why nobody comes in from here. */
export const BorrowedMembers: Story = {
  args: { household: { ...CONFIGURED_HOUSEHOLD, others: null } },
  play: async ({ canvasElement }) => {
    const members = part(canvasElement, 'Quem está')
    await userEvent.click(members.getByText('Pôr ou tirar pessoas'))
    await expect(
      members.getByText(/^Só quem está na Casa e entra/),
    ).toBeVisible()
    await expect(
      members.queryByRole('button', { name: 'Pôr na Casa' }),
    ).toBeNull()
  },
}

/** A new Casa: each part says what goes in it. */
export const Empty: Story = {
  args: { household: HOUSEHOLD, stats: null },
}

/** "Pôr na Casa" stands on the select's line, one tap from the page. */
export const EditingMembers: Story = {
  play: async ({ canvasElement }) => {
    const members = part(canvasElement, 'Quem está')
    await userEvent.click(members.getByText('Pôr ou tirar pessoas'))
    const select = members.getByLabelText('Pessoa').getBoundingClientRect()
    const add = members
      .getByRole('button', { name: 'Pôr na Casa' })
      .getBoundingClientRect()
    await expect(add.top).toBeCloseTo(select.top, 0)
    await expect(add.height).toBeCloseTo(select.height, 0)
    await expect(members.getAllByText('Iara')).toHaveLength(2)
    await expect(members.getAllByText('Iara')[0]).not.toBeVisible()
  },
}

export const EditingCollection: Story = {
  play: async ({ canvasElement }) => {
    const collection = part(canvasElement, 'Coleção')
    await userEvent.click(collection.getByText('Pôr ou tirar da Coleção'))
    await userEvent.click(collection.getByText('Tirar O Farol (2019)'))
    await expect(
      collection.getByRole('button', { name: 'Tirar O Farol da Coleção' }),
    ).toBeVisible()
  },
}

/** What the services answer, in place of the read after the page. */
const answering = (statuses: ServiceStatuses) =>
  function Answering(Story: () => ReactNode) {
    useQueryClient().setQueryData(
      ['casa', 'casa-do-bruno', 'servicos'],
      statuses,
    )
    return <Story />
  }

const WORKING: ServiceStatuses = {
  debrid: [
    {
      service: 'real-debrid',
      status: {
        state: 'active',
        detail: {
          service: 'real-debrid',
          account: 'casa-do-bruno',
          premiumUntil: '2027-02-20',
        },
      },
    },
  ],
  deepl: { state: 'active', detail: { used: 1234, limit: 500_000 } },
  opensubtitles: {
    state: 'active',
    detail: {
      username: 'casa-do-bruno',
      level: 'Free',
      remaining: 18,
      allowed: 20,
    },
  },
}

const noForm = async (canvasElement: HTMLElement) => {
  const boxes = within(canvasElement).queryAllByRole('textbox')
  for (const box of boxes) await expect(box).not.toBeVisible()
  for (const secret of canvasElement.querySelectorAll('[type=password]'))
    await expect(secret).not.toBeVisible()
}

/** Everything on: a line a service with its state, and each device once.
 * The two of one name say the end of their ids. */
export const Technical: Story = {
  args: { technical: 'tecnicos' },
  decorators: [answering(WORKING)],
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent('Quem pode mudar: você.')
    await noForm(canvasElement)
    const services = part(canvasElement, 'Serviços')
    await expect(
      services.getByRole('link', { name: /^Real-Debrid/ }),
    ).toHaveTextContent('premium até 20 fev 2027')
    await expect(
      services.getByRole('link', { name: /^DeepL/ }),
    ).toHaveAttribute('href', '/casas/casa-do-bruno?ajustes=deepl')
    await expect(services.queryByText('Adicionar')).toBeNull()
    const devices = part(canvasElement, 'Aparelhos')
    await expect(
      devices.getByRole('link', { name: /^TV da sala Último uso em/ }),
    ).toHaveAttribute(
      'href',
      '/casas/casa-do-bruno?ajustes=aparelho-tv-da-sala-4f2a',
    )
    await expect(
      devices.getByRole('link', { name: /^Pixel 8 · 7CA7/ }),
    ).toBeVisible()
  },
}

/** Everything off: what each service is for, and the way to add it. */
export const TechnicalOff: Story = {
  args: { technical: 'tecnicos', household: HOUSEHOLD },
  play: async ({ canvasElement }) => {
    await noForm(canvasElement)
    const services = part(canvasElement, 'Serviços')
    for (const [name, view] of [
      ['Real-Debrid', 'debrid'],
      ['DeepL', 'deepl'],
      ['OpenSubtitles', 'opensubtitles'],
    ])
      await expect(
        services.getByRole('link', { name: `Adicionar ${name}` }),
      ).toHaveAttribute('href', `/casas/casa-do-bruno?ajustes=${view}`)
  },
}

/** Limpar says which devices, before it disconnects any. */
export const CleaningDevices: Story = {
  args: { technical: 'tecnicos' },
  play: async ({ canvasElement }) => {
    const devices = part(canvasElement, 'Aparelhos')
    await userEvent.click(devices.getByText('Limpar'))
    const listed = devices.getByText(/^Sem uso há 30 dias/)
      .nextElementSibling as HTMLElement
    await expect(listed).toHaveTextContent('Pixel 8 · B0D1')
    await expect(listed).not.toHaveTextContent('7CA7')
    await expect(
      devices.getByRole('button', { name: 'Desconectar 1 aparelho' }),
    ).toBeVisible()
  },
}

/** A TV's page: the approvals by code are behind one line. */
export const DevicePage: Story = {
  args: { technical: 'aparelho-tv-da-sala-4f2a' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: 'TV da sala' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Desconectar' }),
    ).toBeVisible()
    await noForm(canvasElement)
    await userEvent.click(canvas.getByText('Autorizar com código'))
    await expect(canvas.getByText('Administrar no aparelho')).toBeVisible()
    await expect(canvasElement).not.toHaveTextContent('4F2A')
  },
}

/** A service that is off: its form, and only its form. */
export const AddingService: Story = {
  args: { technical: 'deepl', household: HOUSEHOLD },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByLabelText('Chave do DeepL (API Free)'),
    ).toBeVisible()
    await expect(canvas.queryByText('Trocar chave')).toBeNull()
    await expect(canvas.queryByText('Remover chave do DeepL')).toBeNull()
  },
}

/** No debrid key: the form alone, and what to know before saving one. */
export const NoDebridKey: Story = {
  args: { technical: 'debrid', household: HOUSEHOLD },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByLabelText('Chave do serviço')).toBeVisible()
    await expect(canvas.getByLabelText('Serviço')).toHaveValue('real-debrid')
    await expect(canvas.queryByText('Chaves da Casa')).toBeNull()
    await expect(canvasElement).toHaveTextContent(
      'Use apenas conteúdo autorizado',
    )
  },
}

/** One key: its state, no order to choose, and the form behind a line,
 * waiting for a second service. */
export const OneDebridKey: Story = {
  args: { technical: 'debrid' },
  decorators: [answering(WORKING)],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement).toHaveTextContent(
      'Use apenas conteúdo autorizado',
    )
    await noForm(canvasElement)
    await expect(canvasElement).toHaveTextContent('premium até 20 fev 2027')
    await expect(canvasElement).not.toHaveTextContent(/ainda não toca/)
    await expect(canvas.queryByRole('button', { name: /^Subir/ })).toBeNull()
    await expect(canvas.queryByRole('button', { name: /^Descer/ })).toBeNull()
    await expect(
      canvas.getByRole('button', { name: 'Remover chave do Real-Debrid' }),
    ).toBeVisible()
    await userEvent.click(canvas.getByText('Adicionar serviço ou trocar chave'))
    await expect(canvas.getByLabelText('Chave do serviço')).toBeVisible()
    await expect(canvas.getByLabelText('Serviço')).toHaveValue('torbox')
  },
}

const SEVERAL: typeof CONFIGURED_HOUSEHOLD = {
  ...CONFIGURED_HOUSEHOLD,
  debrid: [
    { service: 'torbox', configuredOn: '2026-11-18', plays: true },
    { service: 'real-debrid', configuredOn: '2026-11-12', plays: true },
    { service: 'alldebrid', configuredOn: '2026-11-19', plays: false },
  ],
}

/** The keys of `SEVERAL`, AllDebrid's refused. */
const SEVERAL_ANSWERS: ServiceStatuses = {
  debrid: [
    {
      service: 'torbox',
      status: {
        state: 'active',
        detail: {
          service: 'torbox',
          account: 'casa@example.com',
          premiumUntil: null,
        },
      },
    },
    ...(WORKING.debrid ?? []),
    { service: 'alldebrid', status: { state: 'refused' } },
  ],
}

/** Several keys, in the Casa's order: each with its state, the ones that do
 * not play yet, and the refused one waiting to be pasted again. */
export const SeveralDebridKeys: Story = {
  args: { technical: 'debrid', household: SEVERAL },
  decorators: [answering(SEVERAL_ANSWERS)],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const items = within(
      canvas.getByRole('region', { name: 'Chaves da Casa' }),
    ).getAllByRole('listitem')
    await expect(items).toHaveLength(3)
    const [torbox, realDebrid, allDebrid] = items as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ]
    await expect(torbox).not.toHaveTextContent('ainda não toca')
    await expect(torbox).toHaveTextContent('sem premium agora')
    await expect(realDebrid).not.toHaveTextContent('ainda não toca')
    await expect(allDebrid).toHaveTextContent('recusou a chave salva')
    await expect(allDebrid).toHaveTextContent(
      'AllDebrid ainda não toca no Finder.',
    )
    // The ends move one way only.
    const moves = (item: HTMLElement) =>
      within(item)
        .getAllByRole('button')
        .map((button) => button.textContent)
    await expect(moves(torbox)).toEqual(['Descer', 'Remover chave'])
    await expect(moves(realDebrid)).toEqual([
      'Subir',
      'Descer',
      'Remover chave',
    ])
    await expect(moves(allDebrid)).toEqual(['Subir', 'Remover chave'])
    await expect(canvas.getByLabelText('Serviço')).toHaveValue('alldebrid')
  },
}

/** Without a key, a Dono member asks for the Chave do Finder (#4022). */
export const KeyRequest: Story = {
  args: { technical: 'debrid', household: HOUSEHOLD },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Pedir a Chave do Finder',
      }),
    ).toBeEnabled()
  },
}

/** Asked: the day, and no button. */
export const KeyRequested: Story = {
  args: {
    technical: 'debrid',
    household: { ...HOUSEHOLD, keyRequest: { requestedOn: '2026-11-20' } },
    notice: 'debrid-pedido',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(
        'Chave do Finder pedida em 20 nov 2026. Falta um admin responder.',
      ),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: 'Pedir a Chave do Finder' }),
    ).toBeNull()
  },
}

const LENT = 'Esta Casa pode usar a Chave do Finder.'
const COVERED = 'A chave da Casa precisa de conserto.'

/** A Casa an admin lets use the Chave do Finder (#3451): without a key. */
export const PlatformKey: Story = {
  args: {
    technical: 'debrid',
    household: { ...HOUSEHOLD, platformKey: true, keyRequest: null },
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(LENT)
    await expect(canvasElement).not.toHaveTextContent(COVERED)
  },
}

/** The same on its row of Ajustes técnicos. */
export const PlatformKeyRow: Story = {
  args: {
    technical: 'tecnicos',
    household: { ...HOUSEHOLD, platformKey: true, keyRequest: null },
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(LENT)
  },
}

/** Its own keys need fixing, though films still play: TorBox has no premium
 * and Real-Debrid refuses. */
export const PlatformKeyCovers: Story = {
  args: {
    technical: 'debrid',
    household: { ...SEVERAL, platformKey: true, keyRequest: null },
  },
  decorators: [
    answering({
      debrid: SEVERAL_ANSWERS.debrid?.map((one) =>
        one.service === 'real-debrid'
          ? { ...one, status: { state: 'refused' } }
          : one,
      ),
    }),
  ],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/^A chave da Casa precisa de conserto/),
    ).toBeVisible()
    await expect(canvasElement).toHaveTextContent(LENT)
  },
}

/** Every key works: only that the Casa may use the Chave do Finder. */
export const PlatformKeyIdle: Story = {
  args: {
    technical: 'debrid',
    household: { ...CONFIGURED_HOUSEHOLD, platformKey: true, keyRequest: null },
  },
  decorators: [answering(WORKING)],
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent('premium até 20 fev 2027')
    await expect(canvasElement).toHaveTextContent(LENT)
    await expect(canvasElement).not.toHaveTextContent(COVERED)
  },
}

/** Their row in Ajustes técnicos: which services, and which one refuses. */
export const SeveralDebridKeysRow: Story = {
  args: { technical: 'tecnicos', household: SEVERAL },
  decorators: [answering(SEVERAL_ANSWERS)],
  play: async ({ canvasElement }) => {
    const row = part(canvasElement, 'Serviços').getByRole('link', {
      name: /^TorBox, Real-Debrid e AllDebrid/,
    })
    await expect(row).toHaveTextContent('AllDebrid recusou a chave salva.')
    await expect(row).toHaveTextContent('Recusado')
  },
}

/** The devices' address leads to them. */
export const LinkedToDevices: Story = {
  ...onScreen('/casas/casa-do-bruno?ajustes=tecnicos#tvs'),
  args: { technical: 'tecnicos' },
  play: async ({ canvasElement }) => {
    const section = within(canvasElement).getByRole('region', {
      name: 'Aparelhos',
    })
    await expect(section).toHaveAttribute('id', 'tvs')
    await expect(
      within(section).getByRole('link', { name: 'Conectar' }),
    ).toHaveAttribute('href', '/tv')
  },
}

/** With no device, the way to the guide that puts Finder on a TV (#4021). */
export const NoDevices: Story = {
  args: {
    technical: 'tecnicos',
    household: { ...CONFIGURED_HOUSEHOLD, tvs: [] },
  },
}

/** A key DeepL refused on saving: why, over the form that sent it. */
export const RefusedKey: Story = {
  args: {
    technical: 'deepl',
    household: HOUSEHOLD,
    refusal: 'deepl-recusado',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getAllByRole('alert')).toHaveLength(1)
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'O DeepL recusou essa chave.',
    )
    await expect(
      canvas.getByLabelText('Chave do DeepL (API Free)'),
    ).toBeVisible()
  },
}

/** The services refuse what the Casa saved: their rows say so. */
export const RefusedServices: Story = {
  args: { technical: 'tecnicos' },
  decorators: [
    answering({
      ...WORKING,
      deepl: { state: 'refused' },
      opensubtitles: { state: 'refused' },
    }),
  ],
  play: async ({ canvasElement }) => {
    const services = part(canvasElement, 'Serviços')
    await expect(services.getAllByText('Recusado')).toHaveLength(2)
    await expect(services.getByText(DEEPL_STATUS.refused)).toBeVisible()
  },
}

/** The page of a refused account asks to connect it again, its form open. */
export const RefusedAccount: Story = {
  args: { technical: 'opensubtitles' },
  decorators: [
    answering({
      subtitleProviders: {
        v3: 'answered',
        openSubtitles: 'unknown',
        anonymousSpent: true,
        subdl: 'missing',
        subsource: 'failed',
      },
      opensubtitles: { state: 'refused' },
    }),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText(OPEN_SUBTITLES.refused)).toBeVisible()
    await expect(canvas.getByText('SubDL sem chave do app')).toBeVisible()
    await waitFor(() =>
      expect(canvas.getByLabelText('Usuário do OpenSubtitles')).toBeVisible(),
    )
  },
}

/** The server's answers for Entrar na Casa. */
const sharing = () => {
  const real = window.fetch
  window.fetch = async (input, init) => {
    const action = /\/api\/casa\/(\w+)$/.exec(
      input instanceof Request ? input.url : input.toString(),
    )?.[1]
    if (action === 'senha')
      return Response.json({
        identifier: 'sala-azul',
        password: 'senha de exemplo',
      })
    if (action === 'compartilhar')
      return Response.json({
        url: 'https://finder.example/entrar-na-casa#exemplo',
        until: '26 nov 2026',
        qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M1 1h1v1H1zM2 2h1v1H2z"/></svg>',
      })
    return action === 'cancelar' ? Response.json({}) : real(input, init)
  }
  return () => {
    window.fetch = real
  }
}

/** Entrar na Casa: the password behind Mostrar, no form before Mudar. */
export const Access: Story = {
  args: { technical: 'tecnicos' },
  beforeEach: sharing,
  play: async ({ canvasElement }) => {
    const access = part(canvasElement, 'Entrar na Casa')
    await expect(access.getByText('sala-azul')).toBeVisible()
    await expect(canvasElement).not.toHaveTextContent('senha de exemplo')
    await expect(access.getByLabelText('Nova senha da Casa')).not.toBeVisible()
    await userEvent.click(access.getByRole('button', { name: 'Mostrar senha' }))
    await expect(await access.findByText('senha de exemplo')).toBeVisible()
    await userEvent.click(
      access.getByRole('button', { name: 'Esconder senha' }),
    )
    await expect(canvasElement).not.toHaveTextContent('senha de exemplo')
  },
}

/** Compartilhar: the QR, the link and the way to cancel it. */
export const SharingAccess: Story = {
  args: { technical: 'tecnicos' },
  beforeEach: sharing,
  play: async ({ canvasElement }) => {
    const access = part(canvasElement, 'Entrar na Casa')
    await userEvent.click(access.getByRole('button', { name: 'Compartilhar' }))
    await expect(
      await access.findByRole('img', { name: 'QR do link da Casa' }),
    ).toBeVisible()
    await expect(
      access.getByRole('button', { name: 'Cancelar link' }),
    ).toBeVisible()
  },
}

/** The password was saved before it could be shown. */
export const OldAccess: Story = {
  args: {
    technical: 'tecnicos',
    household: {
      ...CONFIGURED_HOUSEHOLD,
      access: {
        opened: true,
        status: { identifier: 'sala-azul', configuredOn: '18 dez 2025' },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const access = part(canvasElement, 'Entrar na Casa')
    await expect(access.getByText(/pode ser a mesma/)).toBeVisible()
    await expect(access.queryByRole('button', { name: /^Mostrar/ })).toBeNull()
  },
}

/** The login was not saved: its form comes back open. */
export const RefusedAccess: Story = {
  args: { technical: 'tecnicos', refusal: 'acesso' },
  play: async ({ canvasElement }) => {
    await expect(isOpen(canvasElement, 'Entrar na Casa')).toBe(true)
  },
}

const [PAIRED] = CONFIGURED_HOUSEHOLD.tvs ?? []

/** The QR of a device's administration opens its form with the code filled
 * in, and waits for the Dono (#3039). */
export const Approval: StoryObj<typeof HouseholdScreen> = {
  args: {
    household: CONFIGURED_HOUSEHOLD,
    approval: { device: PAIRED!.id, code: 'ADM-0123ABCDEF' },
  },
  play: async ({ canvas }) => {
    const code = canvas.getByLabelText('Código de administração')
    await expect(code).toBeVisible()
    await expect(code).toHaveValue('ADM-0123ABCDEF')
    await expect(canvas.getAllByLabelText('Código da Conta')[0]).toHaveValue('')
    await expect(
      canvas.getByRole('button', { name: 'Autorizar administração' }),
    ).toBeVisible()
  },
}

/** A QR for the Conta of someone else says whose. */
export const OtherConta: StoryObj<typeof HouseholdScreen> = {
  args: {
    household: CONFIGURED_HOUSEHOLD,
    approval: { device: PAIRED!.id, code: 'EU-0123ABCDEF', person: 'ana' },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Conta de @ana')
  },
}
