// The "Nova Sessão" form: empty, with a Catálogo search, with a sentence
// "Ler" read, refused, and without the engine.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { POPULARITY } from './dj-panel.fixture'
import { POPULAR_TAGS } from './tag-picker.fixture'
import { NewSession } from './new-session'
import { FROM_HOUSEHOLD, OFFERED } from './only-ours.fixture'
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
          own: false,
        },
        {
          name: 'Encontro',
          fields: { moods: ['tenso'], unseen: true },
          own: false,
        },
      ],
      sliders: [POPULARITY],
      popularTags: POPULAR_TAGS,
      households: [
        {
          household: 'casa-do-bruno',
          name: 'Casa do Bruno',
          members: ['bruno', 'iara'],
          memberNames: ['Bruno', 'Iara'],
          defaults: { moods: ['leve'], noSad: true },
          services: [],
        },
      ],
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
    // No Casa yet: only the Dono is a chip, and the rest waits in the
    // combobox (#1156).
    await expect(
      canvas.getAllByRole('checkbox', { name: /Bruno|Iara|Quim/ }),
    ).toHaveLength(1)
    await expect(
      canvas.getByRole('combobox', {
        name: new RegExp(SESSIONS.form.others.label),
      }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Casa do Bruno' }),
    ).toHaveAttribute('aria-pressed', 'false')
    await expect(
      canvas.getByRole('button', { name: 'Noite com as crianças' }),
    ).toBeEnabled()
    // Iara, below the minimum, is not checked: no link for her (#971).
    await expect(
      canvas.queryByRole('link', {
        name: SESSIONS.form.ratingModeLabel('Iara'),
      }),
    ).toBeNull()
  },
}

/** Opened on the Casa of her last Session (#1156): its members are the
 * chips, and a friend called in the combobox becomes one more, marked. */
export const FromHousehold: Story = {
  args: {
    draft: {
      fields: {
        attendees: ['bruno', 'iara'],
        household: 'casa-do-bruno',
        moods: ['leve'],
        noSad: true,
      },
      reading: null,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Casa do Bruno' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.getByRole('checkbox', { name: 'Iara' })).toBeChecked()
    await expect(canvas.queryByRole('checkbox', { name: 'Quim' })).toBeNull()
    await userEvent.click(
      canvas.getByRole('combobox', {
        name: new RegExp(SESSIONS.form.others.label),
      }),
    )
    await userEvent.click(
      within(
        canvas.getByRole('listbox', { name: SESSIONS.form.others.list }),
      ).getByRole('option', { name: 'Quim' }),
    )
    await expect(canvas.getByRole('checkbox', { name: 'Quim' })).toBeChecked()
  },
}

/** A new account (#971): only the Dono to choose, so "Mais alguém?" makes
 * a Pessoa right here; "Poucas Notas" links only whom is checked. */
export const NewAccount: Story = {
  args: {
    options: {
      ...meta.args.options,
      people: [
        { person: 'bruno', name: 'Bruno', owner: true, ratingMode: true },
      ],
      households: [],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('textbox', {
        name: new RegExp(SESSIONS.form.addPerson.label),
      }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: SESSIONS.form.addPerson.submit }),
    ).toBeEnabled()
    await expect(
      canvas.getByRole('link', { name: SESSIONS.form.ratingModeOwnLabel }),
    ).toBeVisible()
  },
}

/** Back from "Acrescentar" (#971): Iara made and checked, her rating link
 * under the chips now that she comes. */
export const PersonAdded: Story = {
  args: {
    draft: { fields: { attendees: ['bruno', 'iara'] }, reading: null },
    added: { person: 'iara' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      SESSIONS.form.addPerson.added('Iara'),
    )
    await expect(
      canvas.getByRole('link', { name: SESSIONS.form.ratingModeLabel('Iara') }),
    ).toBeVisible()
  },
}

/** "Acrescentar" refused (#971): why, under the field, over the name. */
export const PersonRefused: Story = {
  args: { added: { refusal: 'existe', typed: 'Iara' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('textbox', {
        name: new RegExp(SESSIONS.form.addPerson.label),
      }),
    ).toHaveValue('Iara')
  },
}

/** An open Session of today (#548): continue in it, or open another, asked
 * once the Dono presses Recomendar (#933). */
export const TodayOpen: Story = {
  args: {
    options: {
      ...meta.args.options,
      today: {
        id: '2026-11-20-iara',
        openedAt: '2026-11-20T23:05:00.000Z',
        attendees: [
          { person: 'bruno', name: 'Bruno', owner: true },
          { person: 'iara', name: 'Iara', owner: false },
        ],
      },
    },
    // Asked only with a Presente in common besides the Dono (#1117).
    attendees: ['bruno', 'iara'],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByText(SESSIONS.form.today(['Iara'], '20h05'), {
        exact: false,
      }),
    ).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: SESSIONS.form.submit }),
    )
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      SESSIONS.form.todayAsk,
    )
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

/** From a Casa with Serviços, Só o que temos on (#500). */
export const OnlyOursFromHousehold: Story = {
  args: {
    options: {
      ...meta.args.options,
      households: [
        {
          household: 'casa-do-bruno',
          name: 'Casa do Bruno',
          members: ['bruno', 'iara'],
          memberNames: ['Bruno', 'Iara'],
          defaults: {},
          services: FROM_HOUSEHOLD.household?.services ?? [],
        },
      ],
      services: OFFERED,
    },
    draft: {
      fields: {
        attendees: ['bruno', 'iara'],
        household: 'casa-do-bruno',
        onlyOurs: {},
      },
      reading: null,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // In "Ajustar", with the Restrições (#1157).
    await userEvent.click(canvas.getByRole('button', { name: 'Ajustar' }))
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Ajustar' }),
    )
    await expect(
      sheet.getByRole('checkbox', { name: 'Só o que temos' }),
    ).toBeChecked()
    await expect(
      sheet.getByText('Netflix e Max, da Casa do Bruno'),
    ).toBeVisible()
  },
}

/** No Casa: the chip opens the picker for this Session (#500). */
export const OnlyOursPicked: Story = {
  args: {
    options: { ...meta.args.options, services: OFFERED },
    refusal: 'servicos',
    draft: {
      fields: { attendees: ['bruno'], onlyOurs: {} },
      reading: null,
    },
  },
}

export const Refused: Story = { args: { refusal: 'presentes' } }

/** Her own Programas after the fixed ones, tagged (#635). */
export const OwnPrograms: Story = {
  args: {
    options: {
      ...meta.args.options,
      presets: [
        ...meta.args.options.presets,
        {
          name: 'Sexta com a Iara',
          fields: { moods: ['leve'], maxDuration: 120, noSad: true },
          own: true,
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Sexta com a Iara seu' }),
    ).toBeEnabled()
  },
}

/** Back from the child Programa's chip (#1103): it stays marked, and
 * the child's age is right under it, as chips. */
export const ChildProgram: Story = {
  args: {
    draft: {
      fields: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: ['leve', 'pra rir'],
        noMoods: ['tenso'],
        child: 0,
        maxDuration: 110,
        noSad: true,
      },
      reading: null,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const chip = canvas.getByRole('button', { name: 'Noite com as crianças' })
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    const ages = within(
      canvas.getByRole('radiogroup', { name: SESSIONS.form.youngestAge }),
    )
    await expect(ages.getByRole('radio', { name: 'L' })).toBeChecked()
    await userEvent.click(ages.getByRole('radio', { name: '10' }))
    await expect(ages.getByRole('radio', { name: '10' })).toBeChecked()
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
  },
}

/** "Salvar como Programa" came back with a name already taken (#635). */
export const SaveProgramRefused: Story = {
  args: { refusal: 'programa-usado' },
}

/** Past the Conta's open Sessions (#527): the form says so. */
export const OverQuota: Story = {
  args: { refusal: 'limite-sessoes' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(SESSIONS.refusals['limite-sessoes']),
    ).toBeVisible()
  },
}

export const Unavailable: Story = { args: { options: null } }
