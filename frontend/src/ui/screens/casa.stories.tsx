import { DEEPL_STATUS, OPEN_SUBTITLES } from '@filmes/finder/administration'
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

/** Each part folded, with whether it is on, and who may change it. */
export const Technical: Story = {
  args: { technical: true },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent('Quem pode mudar: você.')
    for (const name of [
      'Acesso compartilhado',
      'Aparelhos',
      'Serviço de debrid',
      'Tradução de legendas',
      'Legendas do OpenSubtitles',
    ])
      await expect(isOpen(canvasElement, name)).toBe(false)
  },
}

/** A Casa with none of it on. */
export const TechnicalOff: Story = {
  args: { technical: true, household: HOUSEHOLD },
}

/** The devices' address leads to them, open. */
export const LinkedToDevices: Story = {
  ...onScreen('/casas/casa-do-bruno?ajustes=tecnicos#tvs'),
  args: { technical: true },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(isOpen(canvasElement, 'Aparelhos')).toBe(true))
    await expect(
      part(canvasElement, 'Aparelhos').getByRole('link', {
        name: 'Conectar uma TV',
      }),
    ).toBeVisible()
    await expect(isOpen(canvasElement, 'Tradução de legendas')).toBe(false)
  },
}

/** A key DeepL refused: its part comes back open, to try again. */
export const RefusedKey: Story = {
  args: {
    technical: true,
    household: HOUSEHOLD,
    refusal: 'deepl-recusado',
  },
  play: async ({ canvasElement }) => {
    await expect(isOpen(canvasElement, 'Tradução de legendas')).toBe(true)
    await expect(isOpen(canvasElement, 'Legendas do OpenSubtitles')).toBe(false)
  },
}

/** The services refuse what the Casa saved: their parts open by themselves
 * and say so. */
export const RefusedServices: Story = {
  args: { technical: true },
  decorators: [
    function Refused(Story) {
      useQueryClient().setQueryData(['casa', 'casa-do-bruno', 'servicos'], {
        deepl: { state: 'refused' },
        opensubtitles: { state: 'refused' },
      })
      return <Story />
    },
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText(DEEPL_STATUS.refused)).toBeVisible()
    await expect(await canvas.findByText(OPEN_SUBTITLES.refused)).toBeVisible()
    await expect(isOpen(canvasElement, 'Acesso compartilhado')).toBe(false)
  },
}

/** The Acesso compartilhado was not saved: its part comes back open. */
export const RefusedAccess: Story = {
  args: { technical: true, refusal: 'acesso' },
  play: async ({ canvasElement }) => {
    await expect(isOpen(canvasElement, 'Acesso compartilhado')).toBe(true)
  },
}

const [PAIRED] = CONFIGURED_HOUSEHOLD.tvs ?? []

/** The QR of a device's administration opens its form with the code filled
 * in, and waits for the Dono (#3039). */
export const Approval: StoryObj<typeof HouseholdScreen> = {
  args: {
    technical: true,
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
    technical: true,
    household: CONFIGURED_HOUSEHOLD,
    approval: { device: PAIRED!.id, code: 'EU-0123ABCDEF', person: 'ana' },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Conta de @ana')
  },
}
