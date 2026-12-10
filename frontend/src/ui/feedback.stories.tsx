// The Feedback form of a Session: as it opens, with a Catálogo search, with
// "outro filme" picked, refused, unknown and without the engine.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { parseFeedback } from '#/content/feedback-form'
import type { FeedbackPage } from '#/platform/feedback'
import { FEEDBACK } from './feedback.copy'
import { FeedbackScreen } from './feedback'

const PAGE: FeedbackPage = {
  id: '2026-11-20-iara-quim',
  date: '2026-11-20',
  request: 'algo leve',
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
    { person: 'quim', name: 'Quim', owner: false },
  ],
  moods: [],
  constraints: [],
  additions: [],
  stars: {},
  earlier: [],
  recommendation: [
    { position: 1, id: 'tt9000101', title: 'O Farol de Areia' },
    { position: 2, id: 'tt9000601', title: 'Pequenos Milagres' },
  ],
  satisfaction: [
    { person: 'bruno', name: 'Bruno', satisfaction: 1, line: null },
    {
      person: 'iara',
      name: 'Iara',
      satisfaction: 0.1111,
      line: 'Nas últimas noites, Iara gostou menos (deu 2 de 10 a Casa Cheia). A escolha puxa para o lado de Iara.',
    },
    { person: 'quim', name: 'Quim', satisfaction: 1, line: null },
  ],
}

const meta = {
  component: FeedbackScreen,
  args: { session: PAGE.id, page: PAGE },
} satisfies Meta<typeof FeedbackScreen>

export default meta

type Story = StoryObj<typeof meta>

/** The form's Feedback as the server reads it. */
const posted = (canvasElement: HTMLElement) =>
  parseFeedback(
    new FormData(
      within(canvasElement).getByRole<HTMLFormElement>('form', {
        name: FEEDBACK.form.label,
      }),
    ),
  )

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('form', { name: FEEDBACK.form.label }),
    ).toBeVisible()
    // "O que vocês viram?" once, naming the films (#936), and no film
    // chosen by itself.
    await expect(canvas.getAllByText('O que vocês viram?')).toHaveLength(1)
    await expect(
      canvas.getByRole('group', { name: 'O que vocês viram?' }),
    ).toBeVisible()
    for (const radio of canvas.getAllByRole('radio', {
      name: /Areia|Milagres/,
    }))
      await expect(radio).not.toBeChecked()
    // Who is behind in satisfaction now, with the Session it cites.
    const behind = canvas.getByRole('region', {
      name: FEEDBACK.satisfaction.title,
    })
    await expect(behind).toHaveTextContent(
      /Nas últimas noites, Iara gostou menos \(.*Casa Cheia\)/,
    )
    await expect(behind.textContent).not.toMatch(/Quim/)
    // The reactions show once a film is picked.
    await userEvent.click(
      canvas.getByRole('radio', { name: /O Farol de Areia/ }),
    )
    await expect(canvas.getByRole('group', { name: 'Iara' })).toBeVisible()
    // The Dono who looks is "Você" (#346), and every Presente has the 1
    // to 10 in the open.
    await expect(
      canvas.getByRole('group', { name: FEEDBACK.form.you }),
    ).toBeVisible()
    await expect(canvas.queryByRole('group', { name: /Bruno/ })).toBeNull()
    for (const name of ['Iara', 'Quim'])
      await expect(
        canvas.getByRole('group', { name: FEEDBACK.form.ratingLabel(name) }),
      ).toBeVisible()
    await expect(
      canvas.getByRole('group', { name: FEEDBACK.form.ownRatingLabel }),
    ).toBeVisible()
  },
}

/** The Como foi link of each other Presente, to copy and send (#581). */
export const QuickLinks: Story = {
  args: {
    page: {
      ...PAGE,
      quickLinks: [
        {
          person: 'iara',
          name: 'Iara',
          url: 'https://cinema.example/como-foi/s/iara?chave=k',
        },
        {
          person: 'quim',
          name: 'Quim',
          url: 'https://cinema.example/como-foi/s/quim?chave=k',
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Copiar link de Iara',
      }),
    ).toBeVisible()
  },
}

/** What the Cartaz knew (#272): the stars and the films that left the
 * shelf are there, but no film comes chosen by its stars (#936). */
export const FromTheCartaz: Story = {
  args: {
    page: {
      ...PAGE,
      additions: ['chegou a Rosa'],
      stars: {
        [PAGE.recommendation[0]!.id]: 2,
        [PAGE.recommendation[1]!.id]: 4,
      },
      earlier: [{ id: 'tt9001106', title: 'Sessão Maldita' }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('radio', {
        name: new RegExp(PAGE.recommendation[1]!.title),
      }),
    ).not.toBeChecked()
    // A Trocado had 2 stars: they are said, and choose nothing (#936).
    await expect(canvas.getByText(FEEDBACK.form.stars(4))).toBeVisible()
    await expect(posted(canvasElement)).toEqual({ refused: 'filme' })
    // Folded: no film of theirs is marked (#1452).
    await expect(canvas.getByText(FEEDBACK.form.earlierFolded(1))).toBeVisible()
    await expect(canvas.getByText('Sessão Maldita')).not.toBeVisible()
    await expect(canvas.getByText('anotação: “chegou a Rosa”')).toBeVisible()
  },
}

/** Tonight's film marked (#1036): the films that left the shelf fold
 * under one line, so the reactions come right after the list. */
export const TonightMarked: Story = {
  args: {
    page: {
      ...PAGE,
      tonight: PAGE.recommendation[0]!.id,
      earlier: [{ id: 'tt9001106', title: 'Sessão Maldita' }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(FEEDBACK.form.earlierFolded(1))).toBeVisible()
    await expect(canvas.getByText('Sessão Maldita')).not.toBeVisible()
  },
}

export const WithSearch: Story = {
  args: {
    search: {
      query: 'cheia',
      found: {
        query: 'cheia',
        films: [
          {
            id: 'tt9000602',
            title: 'Casa Cheia',
            year: 2021,
            votes: 12000,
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

export const OtherFilm: Story = { args: { film: 'tt9000602' } }

export const Refused: Story = {
  args: { refusal: 'filme' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      FEEDBACK.refusals.filme,
    )
  },
}

export const Unknown: Story = {
  args: { session: 'x', page: 'unknown' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', { level: 1 }),
    ).toHaveTextContent(FEEDBACK.form.unknown)
  },
}

export const Unavailable: Story = {
  args: { session: 'x', page: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      FEEDBACK.unavailable,
    )
  },
}

/** Told already, by someone else: what they saw and the way to it
 * (#272), with no correction to offer. */
export const ToldByAnother: Story = {
  args: {
    session: 'x',
    page: 'unknown',
    told: { title: 'Pequenos Milagres', mine: false },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      FEEDBACK.form.told('Pequenos Milagres'),
    )
    await expect(
      canvas.getByRole('link', { name: FEEDBACK.form.toSession }),
    ).toHaveAttribute('href', '/sessoes/x')
    await expect(
      canvas.queryByRole('link', { name: FEEDBACK.form.correct }),
    ).toBeNull()
  },
}

/** Told already, by a Dono who was there: the way to correct it (#344). */
export const Told: Story = {
  args: {
    session: 'x',
    page: 'unknown',
    told: { title: 'Pequenos Milagres', mine: true },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: FEEDBACK.form.correct }),
    ).toHaveAttribute('href', '/sessoes/x/contar?corrigir=sim')
  },
}

/** Hoje é este (#398): its film is the one that comes chosen, over the
 * stars of another (#936). */
export const Tonight: Story = {
  args: {
    page: {
      ...PAGE,
      stars: { [PAGE.recommendation[0]!.id]: 4 },
      tonight: PAGE.recommendation[1]!.id,
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('radio', {
        name: new RegExp(PAGE.recommendation[1]!.title),
      }),
    ).toBeChecked()
    await expect(posted(canvasElement)).toEqual({
      ok: { film: PAGE.recommendation[1]!.id, reactions: [] },
    })
  },
}

/** Gravar asks first (#936), in the design system's sheet (#1423): the
 * button sits where the thumb rests. While the sheet asks, the bar hides:
 * one velvet on screen (#1214). */
export const ConfirmClose: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const bar = canvasElement.querySelector('[data-action-bar]')
    await userEvent.click(
      canvas.getByRole('radio', { name: /O Farol de Areia/ }),
    )
    await userEvent.click(
      canvas.getByRole('button', { name: FEEDBACK.form.submit }),
    )
    await expect(
      canvas.getByRole('dialog', { name: FEEDBACK.form.confirm }),
    ).toBeVisible()
    await waitFor(() => expect(bar).not.toBeVisible())
    await userEvent.click(
      canvas.getByRole('button', { name: FEEDBACK.form.confirmBack }),
    )
    // The sheet closes once React renders it closed, after the click.
    await waitFor(() =>
      expect(
        canvas.queryByRole('dialog', { name: FEEDBACK.form.confirm }),
      ).toBeNull(),
    )
    // The bar comes back as the sheet closes.
    await waitFor(() => expect(bar).toBeVisible())
  },
}

/** Correcting a told Session (#344): the form comes with what was told,
 * and the Como foi link of whoever has no reaction yet (#936). */
export const Correcting: Story = {
  args: {
    page: {
      ...PAGE,
      quickLinks: [
        {
          person: 'quim',
          name: 'Quim',
          url: 'https://cinema.example/como-foi/s/quim?chave=k',
        },
      ],
    },
    correcting: true,
    film: 'tt9000601',
    draft: {
      bruno: { reaction: 'nota:9', comment: 'lindo' },
      iara: { reaction: 'relato:nao-gostou' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', {
        level: 1,
        name: FEEDBACK.form.correctTitle,
      }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('radio', { name: /Pequenos Milagres/ }),
    ).toBeChecked()
    await expect(
      canvas.getByRole('button', { name: FEEDBACK.form.correctSubmit }),
    ).toBeVisible()
    const copy = canvas.getByRole('button', { name: 'Copiar link de Quim' })
    await expect(copy).toBeVisible()
    // The bar ends the page: nothing after it sits under it (#1298).
    const bar = canvasElement.querySelector('[data-action-bar]')
    await expect(
      bar !== null &&
        Boolean(
          copy.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
    ).toBe(true)
  },
}

/** Over a Feedback Como foi wrote (#1074): the plain form, her Nota shown
 * as hers, and Quim's link still to copy. */
export const TheirOwn: Story = {
  args: {
    page: {
      ...PAGE,
      theirOwn: ['iara'],
      quickLinks: [
        {
          person: 'quim',
          name: 'Quim',
          url: 'https://cinema.example/como-foi/s/quim?chave=k',
        },
      ],
    },
    film: 'tt9000601',
    draft: { iara: { reaction: 'nota:8' } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: FEEDBACK.form.title }),
    ).toBeVisible()
    await expect(
      canvas.getByText(FEEDBACK.form.theirOwn('Iara', 8)),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: FEEDBACK.form.submit }),
    ).toBeVisible()
  },
}

/** Another film over a Feedback Como foi wrote (#1452): her Nota goes
 * with it, and the bar says so before the Dono records. */
export const TheirOwnAnotherFilm: Story = {
  args: {
    page: { ...PAGE, theirOwn: ['iara'], partialFilm: 'tt9000601' },
    film: 'tt9000101',
    draft: { iara: { reaction: 'nota:7' } },
  },
  play: async ({ canvasElement }) => {
    // In the bar, above its button; the closed sheet holds it too.
    const bar = canvasElement.querySelector<HTMLElement>('[data-action-bar]')
    if (!bar) throw new Error('no action bar')
    await expect(
      within(bar).getByText(
        FEEDBACK.form.dropsTheirOwn(
          'Iara',
          7,
          'Pequenos Milagres',
          'O Farol de Areia',
        ),
      ),
    ).toBeVisible()
  },
}

/** A Sessão of séries (#523): the show chosen, and up to which episode. */
export const Show: Story = {
  args: {
    film: 'tt9050701',
    page: {
      ...PAGE,
      kind: 'show',
      recommendation: [{ position: 1, id: 'tt9050701', title: 'Vila Serena' }],
      shows: {
        tt9050701: {
          episodes: [
            {
              episode: 'tt9050711',
              season: 1,
              number: 1,
              code: 'T1E1',
              title: 'Chegada',
            },
            {
              episode: 'tt9050712',
              season: 1,
              number: 2,
              code: 'T1E2',
              title: 'A Maré Volta',
            },
          ],
          start: 'tt9050711',
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('combobox', { name: FEEDBACK.show.episodeLabel }),
    ).toBeVisible()
  },
}
