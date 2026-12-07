// "Restaurar de um pacote" (#642): the upload, the preview of what comes
// in, and what the last post did.
import type { RestoreReport } from '@filmes/engine'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { RestorePackage } from './my-data-restore'
import { MY_DATA_RESTORE } from './my-data-restore.copy'

const TOKEN = '6f1c2d3e-4a5b-4c6d-8e7f-901234567890'

const NONE = {
  vetoes: 0,
  adjustments: 0,
  stated: 0,
  seen: 0,
  groupPicks: 0,
  watchlist: 0,
  imports: 0,
  programs: 0,
  episodes: 0,
  favorites: 0,
}

const REPORT: RestoreReport = {
  person: 'beto',
  from: 'beto',
  sameAccount: true,
  dryRun: true,
  added: {
    ...NONE,
    seen: 214,
    imports: 1,
    watchlist: 9,
    vetoes: 2,
    programs: 1,
    episodes: 18,
    favorites: 4,
  },
  kept: { ...NONE, seen: 3 },
  ignored: {
    sessions: 4,
    people: 1,
    diary: 2,
    lists: 1,
    social: 6,
    households: 1,
    devices: 2,
  },
}

const meta = {
  component: RestorePackage,
  args: { preview: null },
} satisfies Meta<typeof RestorePackage>

export default meta

type Story = StoryObj<typeof meta>

export const Upload: Story = {
  play: async ({ canvasElement }) => {
    const form = within(canvasElement).getByRole('form', {
      name: MY_DATA_RESTORE.title,
    })
    await expect(form).toHaveAttribute('enctype', 'multipart/form-data')
  },
}

export const Preview: Story = {
  args: { token: TOKEN, preview: REPORT },
  play: async ({ canvasElement }) => {
    const form = within(canvasElement).getByRole('form', {
      name: MY_DATA_RESTORE.previewTitle,
    })
    const out = within(form).getByRole('list', {
      name: MY_DATA_RESTORE.ignored.title,
    })
    // 7 kinds come in; the Sessions, her Diário and Listas, the other
    // Pessoas, the social files, the Casas and the devices stay out, each
    // on its own line (#926).
    await expect(within(form).getAllByRole('listitem')).toHaveLength(13)
    await expect(within(out).getAllByRole('listitem')).toHaveLength(6)
    await expect(
      within(form).getByRole('button', { name: MY_DATA_RESTORE.confirm }),
    ).toBeVisible()
  },
}

export const FromAnotherAccount: Story = {
  args: {
    token: TOKEN,
    preview: { ...REPORT, from: 'ana', sameAccount: false },
  },
}

export const NothingNew: Story = {
  args: {
    token: TOKEN,
    preview: { ...REPORT, added: NONE, kept: REPORT.added },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', {
        name: MY_DATA_RESTORE.confirm,
      }),
    ).toBeNull()
  },
}

export const Done: Story = { args: { done: true } }

export const NotAPackage: Story = { args: { refusal: 'nao-e-pacote' } }

export const Expired: Story = { args: { token: TOKEN, refusal: 'expirou' } }
