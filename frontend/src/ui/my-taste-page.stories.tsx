// Meu gosto's page and the two pages Você leads to (#1419): what each
// part adds to her Pessoa page, from the data its route loads.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { MyTastePage } from './my-taste-page'
import type { MyTasteData, MyTasteSearch } from './my-taste-queries'
import { MODERATION } from './moderation.copy'
import { OWN } from './person.fixture'
import { PERSON } from './person.copy'

/** No form came back: every answer of the query absent. */
const SEARCH: MyTasteSearch = {
  feito: undefined,
  erro: undefined,
  em: undefined,
  campo: undefined,
  editar: undefined,
  item: undefined,
  stremio: undefined,
  moderacao: undefined,
  'moderacao-erro': undefined,
  perfil: undefined,
  programa: undefined,
  restaurar: undefined,
  restauro: undefined,
  'restauro-erro': undefined,
  reivindicada: undefined,
}

/** What every part reads, whatever else it loads. */
const ANY_PART = { page: OWN, moderation: { blocked: [], hidden: null } }

/** Gosto's data. */
const DATA: MyTasteData = {
  ...ANY_PART,
  start: undefined,
  trakt: null,
  pending: 0,
  taste: null,
  profile: null,
  programs: null,
  stremio: null,
  restore: null,
  push: undefined,
}

const meta = {
  component: MyTastePage,
  args: { person: 'bruno', part: 'gosto', search: SEARCH, data: DATA },
} satisfies Meta<typeof MyTastePage>

export default meta

type Story = StoryObj<typeof meta>

/** Gosto: Meu gosto's title, its two tabs, and the way to Como o app
 * escolhe beside her Programas. */
export const Taste: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: PERSON.myTaste }),
    ).toBeVisible()
    await expect(canvas.getByRole('link', { name: 'Gosto' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    // Como o app escolhe, the card above her Programas.
    await expect(
      canvasElement.querySelector('a[href="/meu-gosto/como-escolhe"]'),
    ).toBeVisible()
  },
}

/** Conta, its own page: her Perfil's switch and Bloqueados, no tabs. */
export const Account: Story = {
  args: {
    part: 'conta',
    data: {
      ...ANY_PART,
      start: undefined,
      trakt: null,
      pending: 0,
      taste: null,
      programs: null,
      stremio: null,
      restore: null,
      profile: { handle: 'bruno', public: true, showHistory: true },
      push: { ready: true, kinds: ['reminder'], devices: [] },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: PERSON.accountPage }),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('navigation', { name: 'Partes de Meu gosto' }),
    ).toBeNull()
    await expect(
      canvas.getByRole('link', { name: new RegExp(MODERATION.blocked.title) }),
    ).toBeVisible()
  },
}
