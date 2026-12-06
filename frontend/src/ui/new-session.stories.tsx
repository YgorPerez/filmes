// The "Nova Sessão" form: empty, with a Catálogo search, with a sentence
// "Ler" read, refused, and without the engine.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { POPULARITY } from './dj-panel.fixture'
import { POPULAR_TAGS } from './tag-picker.fixture'
import { NewSession } from './new-session'
import { SESSIONS } from './sessions.copy'

const meta = {
  component: NewSession,
  args: {
    options: {
      people: [
        { person: 'bruno', name: 'Bruno', owner: true },
        // Below the ruler's minimum: the rating mode beside her (#571).
        { person: 'iara', name: 'Iara', owner: false, ratingMode: true },
        { person: 'quim', name: 'Quim', owner: false },
      ],
      moods: ['leve', 'pra rir', 'tenso', 'conhecido', 'desconhecido'],
      noMoods: ['leve', 'pra rir', 'tenso'],
      presets: [
        {
          name: 'Noite com as crianças',
          fields: {
            moods: ['leve', 'pra rir'],
            noMoods: ['tenso'],
            child: 0,
            maxDuration: 110,
            noSad: true,
          },
        },
        { name: 'Encontro', fields: { moods: ['tenso'], unseen: true } },
      ],
      sliders: [POPULARITY],
      popularTags: POPULAR_TAGS,
      today: null,
    },
  },
} satisfies Meta<typeof NewSession>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('form', { name: SESSIONS.form.label }),
    ).toBeVisible()
    await expect(canvas.getByRole('checkbox', { name: 'Iara' })).toBeEnabled()
    await expect(
      canvas.getByRole('button', { name: 'Noite com as crianças' }),
    ).toBeEnabled()
  },
}

/** An open Session of today (#548): continue in it, or open another. */
export const TodayOpen: Story = {
  args: {
    options: {
      ...meta.args.options,
      today: {
        id: '2026-11-20-iara',
        attendees: [
          { person: 'bruno', name: 'Bruno', owner: true },
          { person: 'iara', name: 'Iara', owner: false },
        ],
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(SESSIONS.form.today(['Iara']))).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: SESSIONS.form.continueToday }),
    ).toBeEnabled()
    await expect(
      canvas.getByRole('button', { name: SESSIONS.form.another }),
    ).toBeEnabled()
  },
}

export const WithSearch: Story = {
  args: {
    similar: 'tt9000101',
    search: {
      query: 'mare',
      found: {
        query: 'mare',
        films: [
          {
            id: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            votes: 32000,
            rating: null,
            directors: ['Helena Prado'],
            brTitle: null,
            originalTitle: null,
            exact: false,
          },
        ],
        people: [],
        genres: [],
        shows: [],
        series: [],
      },
    },
  },
}

export const ReadDraft: Story = {
  args: {
    note: '6f1c2a90-0000-4000-8000-000000000001',
    draft: {
      fields: {
        request:
          'a Iara, pelo gosto dela, leve, 3 filmes, até 2h, dos anos 90, nacional',
        attendees: ['iara'],
        rule: 'by',
        by: 'iara',
        moods: ['leve', 'pra rir'],
        onlyMoods: ['pra rir'],
        count: 3,
        maxDuration: 120,
        since: 1990,
        until: 1999,
        language: 'pt',
        child: 7,
        triggers: ['aranha'],
        similar: ['tt9001904'],
        unseen: true,
        noSlow: true,
        noViolence: true,
        noSad: true,
        watchlistOnly: true,
      },
      reading: {
        understood: [
          'Presente: Iara',
          'Clima: leve',
          'só pra rir',
          'só das listas',
        ],
        notUnderstood: ['pipoca', 'traz o vinho'],
        ambiguities: [
          {
            field: 'attendees',
            words: 'Teo',
            candidates: [
              { id: 'rosa', label: 'Rosa' },
              { id: 'teo', label: 'Teo' },
            ],
          },
          { field: 'similar', words: 'Amélie', candidates: [] },
        ],
      },
    },
  },
}

/** "Ler" read "uma série" (#512): the toggle comes back on Série. */
export const Show: Story = {
  args: {
    draft: {
      fields: { attendees: ['bruno'], kind: 'show', moods: ['leve'] },
      reading: {
        understood: ['Série de TV', 'Clima: leve'],
        notUnderstood: [],
        ambiguities: [],
      },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('radio', {
        name: SESSIONS.form.kinds.serie,
      }),
    ).toBeChecked()
  },
}

export const Refused: Story = { args: { refusal: 'presentes' } }

export const Unavailable: Story = { args: { options: null } }
