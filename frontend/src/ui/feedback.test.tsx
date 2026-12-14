// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { feedbackActionInput } from '#/content/billboard-input'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parseFeedback, type FeedbackRefusal } from '#/content/feedback-form'
import type { FeedbackPage, FeedbackSession } from '#/platform/feedback'
import { FEEDBACK } from './session-feedback'
import { FeedbackScreen } from './feedback'
import { RATING_SCALE } from './rating-draft'

afterEach(cleanup)

{
  // The Contar of a Sessão of séries (#523): it asks up to which episode
  // they watched, starting at the one the night starts at, and says série
  // and episódio where it says film.

  const episode = (episode: string, code: string, title: string) => ({
    episode,
    season: Number(code[1]),
    number: Number(code[3]),
    code,
    title,
  })

  const PAGE: FeedbackPage = {
    id: '2026-11-20-series',
    date: '2026-11-20',
    request: 'uma série pra começar',
    kind: 'show',
    attendees: [
      { person: 'bruno', name: 'Bruno', owner: true },
      { person: 'iara', name: 'Iara', owner: false },
    ],
    moods: [],
    constraints: [],
    additions: [],
    stars: {},
    earlier: [],
    recommendation: [
      { position: 1, id: 'tt9050701', title: 'Vila Serena' },
      { position: 2, id: 'tt9050703', title: 'Estação Norte' },
    ],
    satisfaction: [],
    shows: {
      tt9050701: {
        episodes: [
          episode('tt9050711', 'T1E1', 'Chegada'),
          episode('tt9050712', 'T1E2', 'A Maré Volta'),
          episode('tt9050713', 'T2E1', 'Inverno'),
        ],
        start: 'tt9050712',
      },
      tt9050703: {
        episodes: [episode('tt9050731', 'T1E1', 'Plataforma 1')],
        start: 'tt9050731',
      },
    },
  }

  const posted = () =>
    parseFeedback(
      feedbackActionInput.read(
        new FormData(
          screen.getByRole('form', {
            name: FEEDBACK.form.label,
          }) as HTMLFormElement,
        ),
      ),
    )

  describe('the Contar of a Sessão of séries', () => {
    it('asks up to which episode, from the one the night starts at', async () => {
      render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
      const user = userEvent.setup()

      await user.click(screen.getByRole('radio', { name: /Vila Serena/ }))
      const select = screen.getByRole('combobox', {
        name: FEEDBACK.show.episodeLabel,
      })
      expect(
        [...(select as HTMLSelectElement).options].map((o) => o.text),
      ).toEqual(['T1E2 · A Maré Volta', 'T2E1 · Inverno'])
      expect(posted()).toEqual({
        ok: { film: 'tt9050701', reactions: [], upTo: 'tt9050712' },
      })

      await user.selectOptions(select, 'tt9050713')
      expect(posted()).toMatchObject({ ok: { upTo: 'tt9050713' } })
      expect(screen.getByText(FEEDBACK.show.other)).toBeTruthy()
      expect(screen.getByText(FEEDBACK.show.reactionsLead(false))).toBeTruthy()
    })

    it('a correction comes with the episode told', () => {
      render(
        <FeedbackScreen
          session={PAGE.id}
          page={PAGE}
          film="tt9050701"
          upTo="tt9050713"
          correcting
        />,
      )

      expect(posted()).toMatchObject({
        ok: { film: 'tt9050701', upTo: 'tt9050713', correct: true },
      })
    })

    it('says série in a refusal about the title', () => {
      render(<FeedbackScreen session={PAGE.id} page={PAGE} refusal="filme" />)

      expect(screen.getByText(FEEDBACK.show.refusals.filme)).toBeTruthy()
    })

    it('a film Sessão asks no episode', () => {
      const { kind: _, shows: __, ...films } = PAGE
      render(<FeedbackScreen session={PAGE.id} page={films} film="tt9050701" />)

      expect(
        screen.queryByRole('combobox', { name: FEEDBACK.show.episodeLabel }),
      ).toBeNull()
      expect(posted()).toEqual({ ok: { film: 'tt9050701', reactions: [] } })
    })
  })
}

{
  // The Feedback form as the Dono fills it, one test per kind of reaction:
  // what it posts is what the server reads (`parseFeedback`, the same reader
  // the route uses).

  const SESSION: FeedbackSession = {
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
  }

  const PAGE: FeedbackPage = {
    ...SESSION,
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

  function show(page: FeedbackPage = PAGE, refusal?: FeedbackRefusal) {
    render(<FeedbackScreen session={page.id} page={page} refusal={refusal} />)
    return {
      user: userEvent.setup(),
      form: screen.getByRole('form', { name: FEEDBACK.form.label }),
    }
  }

  /** The form's Feedback as the server reads it. */
  const posted = (form: HTMLElement) => {
    const element = form as HTMLFormElement
    expect(element.method).toBe('post')
    expect(new URL(element.action).pathname).toBe(
      '/feedback/2026-11-20-iara-quim/enviar',
    )
    return parseFeedback(feedbackActionInput.read(new FormData(element)))
  }

  /** Her Nota on the 1 to 10 (#272). */
  const rate = (name: string, n: string) =>
    within(
      screen.getByRole('group', { name: FEEDBACK.form.ratingLabel(name) }),
    ).getByRole('radio', { name: RATING_SCALE.option(Number(n)) })
  /** The Dono's own Nota. */
  const ownRating = (n: string) =>
    within(
      screen.getByRole('group', { name: FEEDBACK.form.ownRatingLabel }),
    ).getByRole('radio', { name: RATING_SCALE.option(Number(n)) })
  /** Her reaction's radio by its value: a Relato's pill, or "sem reação". */
  const reaction = (person: string, value: string) =>
    document.querySelector(
      `input[name="reacao.${person}"][value="${value}"]`,
    ) as HTMLInputElement | null
  const comment = (name: string) =>
    screen.getByLabelText(`Comentário: ${name}`, { exact: false })

  describe('FeedbackScreen', () => {
    it('records the Dono’s Nota for a film of the list', async () => {
      const { user, form } = show()
      await user.click(screen.getByLabelText(/O Farol de Areia/))
      await user.click(ownRating('9'))
      expect(posted(form)).toEqual({
        ok: {
          film: 'tt9000101',
          reactions: [
            {
              person: 'bruno',
              kind: 'rating',
              rating: '4,5',
              comment: undefined,
            },
          ],
        },
      })
    })

    it('records the Nota another Presente gave, with her comment', async () => {
      const { user, form } = show()
      await user.click(screen.getByLabelText(/Pequenos Milagres/))
      await user.click(rate('Iara', '4'))
      await user.type(comment('Iara'), 'lento demais ')
      expect(posted(form)).toEqual({
        ok: {
          film: 'tt9000601',
          reactions: [
            {
              person: 'iara',
              kind: 'rating',
              rating: '2',
              comment: 'lento demais',
            },
          ],
        },
      })
    })
  })

  describe('FeedbackScreen, what the Cartaz knows (#272)', () => {
    it('starts on no film, even the only one left, and offers the ones that left the shelf (#936)', async () => {
      const { user, form } = show({
        ...PAGE,
        recommendation: [PAGE.recommendation[0]!],
        earlier: [{ id: 'tt9001106', title: 'Sessão Maldita' }],
      })
      expect(
        (screen.getByLabelText(/O Farol de Areia/) as HTMLInputElement).checked,
      ).toBe(false)
      // Folded, as no film of theirs is marked (#1452).
      const fold = screen.getByText(FEEDBACK.form.earlierFolded(1))
      expect(fold.closest('details')?.open).toBe(false)
      await user.click(fold)
      await user.click(screen.getByLabelText(/Sessão Maldita/))
      expect(posted(form)).toEqual({ ok: { film: 'tt9001106', reactions: [] } })
    })
  })

  describe('FeedbackScreen, the Dono and alone (#346)', () => {
    it('says nothing of the others when the Dono is the only Presente', async () => {
      const { user } = show({
        ...PAGE,
        attendees: PAGE.attendees.slice(0, 1),
        satisfaction: PAGE.satisfaction.slice(0, 1),
      })
      await user.click(screen.getByLabelText(/O Farol de Areia/))
      const reactions = screen
        .getByRole('heading', { name: FEEDBACK.form.reactions(true) })
        .closest('fieldset')!
      expect(reactions.textContent).not.toContain('Para os outros')
      expect(reactions.textContent).toContain(FEEDBACK.form.reactionsLead(true))
      cleanup()
      show()
      expect(document.body.textContent).toContain('Para os outros')
    })
  })

  describe('FeedbackScreen, Relatos and the choice', () => {
    it('records a Relato of the Dono about another Presente', async () => {
      const { user, form } = show()
      await user.click(screen.getByLabelText(/Pequenos Milagres/))
      await user.click(reaction('quim', 'relato:nao-gostou')!)
      await user.click(reaction('iara', 'relato:gostou')!)
      expect(posted(form)).toEqual({
        ok: {
          film: 'tt9000601',
          reactions: [
            { person: 'iara', kind: 'report', level: 'gostou' },
            { person: 'quim', kind: 'report', level: 'não gostou' },
          ].map((r) => ({ ...r, comment: undefined })),
        },
      })
    })

    it('folds the Relato in "não sei a nota": one scale per row', () => {
      show()
      const relato = reaction('iara', 'relato:gostou')!
      const fold = relato.closest('details')!
      expect(fold.open).toBe(false)
      expect(fold.querySelector('summary')!.textContent).toBe(
        FEEDBACK.form.noRatingKnown,
      )
      expect(reaction('iara', '')!.closest('details')).toBeNull()
    })

    it('offers no Relato for the Dono: she speaks with her Nota', () => {
      show()
      expect(reaction('bruno', 'relato:gostou')).toBeNull()
      expect(reaction('bruno', '')).toBeTruthy()
      expect(reaction('iara', 'relato:gostou')).toBeTruthy()
    })

    it('asks for reactions only once a film is chosen, and drops a film refusal then', async () => {
      const { user } = show(PAGE, 'filme')
      const reactions = screen
        .getByRole('heading', { name: FEEDBACK.form.reactions(false) })
        .closest('fieldset')!
      expect(reactions.className).toContain('hidden')
      expect(screen.getByRole('alert')).toBeTruthy()
      await user.click(screen.getByLabelText(/O Farol de Areia/))
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('records a film out of the list by its title', async () => {
      const { user, form } = show()
      await user.click(screen.getByLabelText(FEEDBACK.form.other))
      await user.type(
        screen.getByLabelText(FEEDBACK.form.search, { exact: false }),
        'Casa Cheia (2001)',
      )
      expect(posted(form)).toEqual({
        ok: { film: 'Casa Cheia (2001)', reactions: [] },
      })
    })

    it('records "não vimos nada", with no reaction', async () => {
      const { user, form } = show()
      await user.click(screen.getByLabelText(/Não vimos nada/))
      expect(posted(form)).toEqual({ ok: { film: null, reactions: [] } })
    })
  })

  describe('FeedbackScreen, checks and satisfaction', () => {
    it('omits reactions when the choice changes to "não vimos nada"', async () => {
      const { user, form } = show()
      await user.click(screen.getByLabelText(/O Farol de Areia/))
      await user.click(ownRating('6'))
      await user.click(screen.getByLabelText(/Não vimos nada/))
      expect(posted(form)).toEqual({ ok: { film: null, reactions: [] } })
    })

    it('refuses a comment with no Nota or Relato', async () => {
      const { user, form } = show()
      await user.click(screen.getByLabelText(/O Farol de Areia/))
      await user.type(comment('Quim'), 'dormiu')
      expect(posted(form)).toEqual({ refused: 'comentario' })
    })

    it('refuses a form with no film', () => {
      const { form } = show()
      expect(posted(form)).toEqual({ refused: 'filme' })
    })

    it('says nobody is behind, and has no satisfaction alone', () => {
      show({
        ...PAGE,
        satisfaction: PAGE.satisfaction.map((c) => ({ ...c, line: null })),
      })
      expect(
        screen.getByRole('region', { name: FEEDBACK.satisfaction.title })
          .textContent,
      ).toContain(FEEDBACK.satisfaction.empty)
      cleanup()
      show({
        ...PAGE,
        attendees: PAGE.attendees.slice(0, 1),
        satisfaction: PAGE.satisfaction.slice(0, 1),
      })
      expect(
        screen.queryByRole('region', { name: FEEDBACK.satisfaction.title }),
      ).toBe(null)
    })
  })

  describe('parseFeedback correcting (#344)', () => {
    it('reads corrigir=sim as a correction, and nothing else', () => {
      const form = (fields: Record<string, string>) => {
        const data = new FormData()
        for (const [name, value] of Object.entries(fields))
          data.set(name, value)
        return parseFeedback(feedbackActionInput.read(data))
      }
      expect(form({ filme: 'nada', corrigir: 'sim' })).toEqual({
        ok: { film: null, reactions: [], correct: true },
      })
      expect(form({ filme: 'nada', corrigir: 'x' })).toEqual({
        ok: { film: null, reactions: [] },
      })
    })
  })

  describe('parseFeedback', () => {
    const form = (fields: Record<string, string>) => {
      const data = new FormData()
      for (const [name, value] of Object.entries(fields)) data.set(name, value)
      return parseFeedback(feedbackActionInput.read(data))
    }

    it.each<Record<string, string>>([
      { filme: 'tt1', 'reacao.iara': 'nota:4,5' },
      { filme: 'tt1', 'reacao.iara': 'nota:11' },
      { filme: 'tt1', 'reacao.iara': 'relato:amou' },
      { filme: 'tt1', 'reacao.iara': 'estrelas' },
      { filme: '../x' },
    ])('refuses what the form does not offer: %j', (fields) => {
      expect(form(fields)).toEqual({ refused: 'pedido' })
    })
  })

  describe('the Catálogo search', () => {
    it('comes back from the Catálogo search with its film chosen', () => {
      const search = {
        query: 'cheia',
        found: {
          query: 'cheia',
          films: [
            {
              id: 'tt9000602',
              title: 'Casa Cheia',
              year: 2021,
              votes: 50000,
              rating: null,
              directors: [],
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
      }
      const form = () => screen.getByRole('form', { name: FEEDBACK.form.label })

      // The form's defaults are set when the page loads, as after the link
      // (before the JavaScript: `feedback-plain.test.tsx`).
      render(
        <FeedbackScreen
          session={PAGE.id}
          page={PAGE}
          search={search}
          film="tt9000602"
        />,
      )
      expect(posted(form())).toEqual({
        ok: { film: 'tt9000602', reactions: [] },
      })
      expect(screen.getByText('Casa Cheia', { selector: 'p' })).toBeTruthy()
      expect(
        (screen.getByLabelText(FEEDBACK.form.other) as HTMLInputElement)
          .checked,
      ).toBe(true)

      cleanup()
      render(<FeedbackScreen session={PAGE.id} page={PAGE} film="tt9000601" />)
      expect(posted(form())).toEqual({
        ok: { film: 'tt9000601', reactions: [] },
      })
      expect(
        (
          screen.getByLabelText(FEEDBACK.form.search, {
            exact: false,
          }) as HTMLInputElement
        ).value,
      ).toBe('')
    })
  })

  it('over a Feedback Como foi wrote, shows her Nota as hers and keeps it (#1074)', async () => {
    const page = { ...PAGE, theirOwn: ['iara'] }
    render(
      <FeedbackScreen
        session={PAGE.id}
        page={page}
        film="tt9000601"
        draft={{ iara: { reaction: 'nota:8' } }}
      />,
    )
    const user = userEvent.setup()
    const form = screen.getByRole('form', { name: FEEDBACK.form.label })
    expect(screen.getByText(FEEDBACK.form.theirOwn('Iara', 8))).toBeTruthy()
    // Her row has no scale to change it: the Nota is hers.
    expect(
      screen.queryByRole('group', { name: FEEDBACK.form.ratingLabel('Iara') }),
    ).toBeNull()
    // Not a correction: the form tells it, and the engine merges.
    expect(
      screen.getByRole('button', { name: FEEDBACK.form.submit }),
    ).toBeTruthy()
    await user.type(comment('Iara'), 'amou')
    expect(posted(form)).toEqual({
      ok: {
        film: 'tt9000601',
        reactions: [
          { person: 'iara', kind: 'rating', rating: '4', comment: 'amou' },
        ],
      },
    })
  })

  describe('FeedbackScreen, another film over a Como foi Nota (#1452)', () => {
    const partial = {
      ...PAGE,
      theirOwn: ['iara'],
      partialFilm: 'tt9000601',
      earlier: [{ id: 'tt9001106', title: 'Sessão Maldita' }],
    }

    it('says the Nota goes before recording another film, and again in the question', async () => {
      render(
        <FeedbackScreen
          session={PAGE.id}
          page={partial}
          film="tt9000601"
          draft={{ iara: { reaction: 'nota:7' } }}
        />,
      )
      const user = userEvent.setup()
      const drops = FEEDBACK.form.dropsTheirOwn(
        'Iara',
        7,
        'Pequenos Milagres',
        'O Farol de Areia',
      )
      expect(screen.queryByText(drops)).toBeNull()
      await user.click(screen.getByLabelText(/O Farol de Areia/))
      // Above the bar's button, and in the question it opens.
      expect(screen.getAllByText(drops).length).toBeGreaterThan(0)
      await user.click(
        screen.getByRole('button', { name: FEEDBACK.form.submit }),
      )
      expect(within(screen.getByRole('dialog')).getByText(drops)).toBeTruthy()
    })

    it('opens the earlier films when the film marked is one of them', () => {
      render(
        <FeedbackScreen session={PAGE.id} page={partial} film="tt9001106" />,
      )
      const fold = screen.getByText(FEEDBACK.form.earlierFolded(1))
      expect(fold.closest('details')?.open).toBe(true)
    })
  })
}
