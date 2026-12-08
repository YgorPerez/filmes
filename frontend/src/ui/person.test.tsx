// @vitest-environment happy-dom
// Each form of a Pessoa's page, as the Dono fills it: what it posts is the
// action the server runs (`parseAction`, the same reader the route uses).
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  formProblem,
  parseAction,
  PERSON_NOTICES,
  PERSON_REFUSALS,
} from '#/content/person-action'
import type { PersonPage } from '#/platform/people'
import { PERSON } from './person.copy'
import { RATING_SCALE } from './rating-scale.copy'
import {
  RATING_SCREEN_SOURCE,
  SETUP_STEPS,
  type SetupStep,
} from '@filmes/engine'
import type { SetupView } from '#/platform/setup-guide'
import { MY_START } from './my-start.copy'
import type { MyStart } from './my-start'
import { PersonScreen } from './person'
import { TASTE_ANALYSIS } from './person-taste-analysis.copy'
import { ANALYSIS } from './person-taste-analysis.fixture'

afterEach(cleanup)

// The Catálogo the targets' search finds (#273): a genre and a film,
// whatever is typed; "Terror", the genre's whole name, after five films
// called Terror, as the engine answers it (#447).
vi.mock('./kit/film-search', () => {
  const film = (id: string, title: string, year: number, exact: boolean) => ({
    id,
    title,
    year,
    votes: 32000,
    rating: null,
    directors: ['Rui Tavares'],
    exact,
  })
  const genre = (id: string, label: string, exact: boolean) => ({
    id,
    label,
    links: ['genre'],
    filmCount: 3,
    knownFor: [],
    exact,
  })
  const answer = (query: string) => {
    const homonyms = query === 'Terror'
    const films = homonyms
      ? [1978, 2026, 2016, 1980, 2001].map((year, i) =>
          film(`tt90447${String(i)}`, 'Terror', year, true),
        )
      : [film('tt9000401', 'Fronteira', 2008, false)]
    const genres = [
      homonyms
        ? genre('Q200092', 'filme de terror', true)
        : genre('Q9001801', 'Terror', false),
    ]
    return Promise.resolve({
      query,
      found: { query, films, people: [], genres, series: [] },
    })
  }
  return { searchFilms: answer, searchCatalog: answer }
})

const IARA: PersonPage = {
  person: 'iara',
  name: 'Iara',
  aliases: ['ia'],
  owner: false,
  viewer: { person: 'bruno', name: 'Bruno', admin: false },
  vetoes: [
    {
      text: 'nunca vê terror',
      target: 'Q9001801',
      label: 'Terror',
      date: '2026-11-19',
      factId: 'vetos:1',
    },
  ],
  adjustments: [
    { link: 'cast', level: 'none', date: '2026-11-18', factId: 'ajustes:1' },
  ],
  stated: [
    {
      text: 'adoro os filmes dela',
      source: 'questionário',
      date: '2026-11-17',
      specific: true,
      reaction: 'love',
      target: 'Q9000018',
      label: 'Sofia Rangel',
      kind: 'stated',
      strength: 'strong',
      rating: null,
      factId: 'declarados:1',
    },
    {
      text: 'Ótimo',
      source: 'Letterboxd da Iara',
      date: '2025-01-01',
      specific: true,
      reaction: null,
      target: 'tt9000101',
      label: 'O Farol de Areia',
      kind: 'stated',
      strength: 'moderate',
      rating: null,
      factId: 'letterboxd:1',
    },
  ],
  reports: [
    {
      text: 'odeia filme lento',
      source: 'descrição do Dono',
      date: '2026-11-16',
      specific: false,
      reaction: null,
      target: null,
      label: null,
      kind: 'report',
      strength: 'weak',
      rating: null,
      factId: 'relatos:1',
    },
  ],
  seen: [
    {
      film: 'tt9000602',
      title: 'Casa Cheia',
      rating: 4.5,
      date: '2026-11-15',
      source: 'conversa com o Dono',
      factId: 'vistos:1',
    },
  ],
  favorites: [],
  openQuestions: [
    {
      text: 'a Iara curte terror?',
      subject: 'Q9001801',
      label: 'Terror',
      date: '2026-11-14',
      skips: 1,
      factId: 'perguntas_abertas:1',
    },
    {
      text: 'curte comédia boba?',
      subject: 'silly_comedy',
      label: 'comédia boba',
      date: '2026-11-14',
      skips: 1,
      factId: 'perguntas_abertas:2',
    },
  ],
  ratings: [
    {
      filmId: 'tt9000401',
      title: 'Fronteira',
      originalTitle: null,
      rating: 4,
      date: '2025-08-30',
      source: 'Letterboxd da Iara',
      kind: 'rating',
      factId: 'notas:1',
    },
  ],
  tagGroups: [
    { key: 'silly_comedy', label: 'comédia boba' },
    { key: 'slow', label: 'lento' },
  ],
  sessions: { total: 0, recent: [], satisfaction: null },
  imported: false,
  compatibility: null,
  likes: null,
}

/** Searches a target's field and picks what `name` the result has. */
async function pick(
  user: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  field: RegExp,
  name: RegExp,
) {
  await user.type(within(form).getByRole('combobox', { name: field }), 'xx')
  await user.click(await within(form).findByRole('option', { name }))
}

const show = (page: PersonPage = IARA) =>
  render(<PersonScreen slug={page.person} page={page} />)

/** The form's action as the server reads it. */
const posted = (form: HTMLElement, person = 'iara') => {
  expect(form).toBeInstanceOf(HTMLFormElement)
  const element = form as HTMLFormElement
  expect(element.method).toBe('post')
  expect(new URL(element.action).pathname).toBe(`/pessoas/${person}/acao`)
  return parseAction(new FormData(element))
}

const section = (name: string) => screen.getByRole('region', { name })

/** Opens a `<details>` by its summary and gives the form in it. */
async function open(region: HTMLElement, summary: string) {
  const user = userEvent.setup()
  await user.click(within(region).getByText(summary))
  return { user, form: within(region).getByRole('form', { name: summary }) }
}

describe('the rating mode for a Pessoa she keeps (#571)', () => {
  const rateLink = () =>
    screen.queryByRole('link', { name: PERSON.notes.ratingMode('Iara') })

  it('links a Pessoa below the minimum to the rating mode for her', () => {
    show({ ...IARA, ratingMode: true })
    expect(rateLink()?.getAttribute('href')).toBe(
      '/galeria/avaliar?pessoa=iara',
    )
  })

  it('has no link from the minimum on', () => {
    show({ ...IARA, ratingMode: false })
    expect(rateLink()).toBeNull()
  })
})

describe('the target search (#447)', () => {
  beforeEach(() => {
    show()
  })

  it('puts the genre whose name is the whole query above five films of that name (#447)', async () => {
    const { user, form } = await open(
      section(PERSON.vetoes.title),
      PERSON.vetoes.add,
    )
    const fields = within(form)
    await user.type(
      fields.getByRole('combobox', { name: /^Diga o quê/ }),
      'Terror',
    )

    const results = await fields.findByRole('listbox')
    const options = within(results).getAllByRole('option')
    expect(options).toHaveLength(5)
    expect(options[0]?.textContent).toMatch(/^filme de terror.*gênero/)
  })

  it('says to pick a result when a name was typed and none picked (#447)', async () => {
    const { user, form } = await open(
      section(PERSON.vetoes.title),
      PERSON.vetoes.add,
    )
    const fields = within(form)
    await user.type(
      fields.getByLabelText(PERSON.vetoes.text, { exact: false }),
      'nunca vê terror',
    )
    const target = fields.getByRole('combobox', { name: /^Diga o quê/ })
    await user.type(target, 'Terror')
    await fields.findByRole('listbox')

    await user.click(fields.getByRole('button', { name: PERSON.save }))

    expect(target.getAttribute('aria-invalid')).toBe('true')
    const said = document.getElementById(
      target.getAttribute('aria-describedby') ?? '',
    )
    expect(said?.textContent).toBe('Escolha um resultado da busca para o alvo.')
  })
})

describe('PersonScreen forms', () => {
  beforeEach(() => {
    show()
  })

  it('records a Veto to a genre found by name, no ID to paste', async () => {
    const { user, form } = await open(
      section(PERSON.vetoes.title),
      PERSON.vetoes.add,
    )
    const fields = within(form)
    await user.type(
      fields.getByLabelText(PERSON.vetoes.text, { exact: false }),
      'nunca vê terror',
    )
    await pick(user, form, /^Diga o quê/, /^Terror.*gênero/)
    expect(fields.getByText('Terror · gênero')).toBeTruthy()
    expect(posted(form)).toEqual({
      kind: 'veto',
      text: 'nunca vê terror',
      target: 'Q9001801',
      group: false,
    })
  })

  it('records a Veto to a tag group', async () => {
    const { user, form } = await open(
      section(PERSON.vetoes.title),
      PERSON.vetoes.add,
    )
    const fields = within(form)
    await user.type(
      fields.getByLabelText(PERSON.vetoes.text, { exact: false }),
      'nada bobo',
    )
    await user.click(fields.getByRole('radio', { name: 'comédia boba' }))
    expect(posted(form)).toEqual({
      kind: 'veto',
      text: 'nada bobo',
      target: 'silly_comedy',
      group: true,
    })
  })
})

describe('PersonScreen forms', () => {
  beforeEach(() => {
    show()
  })

  it('records a Declarado with a target and a reaction', async () => {
    const { user, form } = await open(
      section(PERSON.stated.title),
      PERSON.stated.add,
    )
    const fields = within(form)
    await user.type(fields.getByLabelText(PERSON.text), 'adora suspense')
    await pick(user, form, /^Sobre o quê/, /^Terror.*gênero/)
    await user.selectOptions(fields.getByLabelText(PERSON.reaction), 'ama')
    await user.type(
      fields.getByLabelText(PERSON.source, { exact: false }),
      'jantar',
    )
    expect(posted(form)).toEqual({
      kind: 'state',
      text: 'adora suspense',
      target: 'Q9001801',
      reaction: 'love',
      source: 'jantar',
    })
  })

  it('records a Relato with just the text', async () => {
    const { user, form } = await open(
      section(PERSON.reports.title),
      PERSON.reports.add,
    )
    await user.type(within(form).getByLabelText(PERSON.text), 'odeia musical')
    expect(posted(form)).toEqual({
      kind: 'report',
      text: 'odeia musical',
      target: undefined,
      reaction: undefined,
      source: undefined,
    })
  })

  it('records a Já visto with her Nota', async () => {
    const { user, form } = await open(
      section(PERSON.seen.title),
      PERSON.seen.add,
    )
    const fields = within(form)
    await pick(user, form, /^Filme/, /^Fronteira/)
    // The one scale of a Nota every screen uses (#330, #923).
    await user.click(
      within(fields.getByRole('group', { name: RATING_SCALE.label })).getByRole(
        'radio',
        { name: RATING_SCALE.option(7) },
      ),
    )
    expect(posted(form)).toEqual({
      kind: 'seen',
      film: 'tt9000401',
      rating: '7/10',
      source: undefined,
    })
  })
})

describe('PersonScreen forms', () => {
  beforeEach(() => {
    show()
  })

  it('marks the field a Veto lacks, and keeps the post', async () => {
    const { user, form } = await open(
      section(PERSON.vetoes.title),
      PERSON.vetoes.add,
    )
    const fields = within(form)
    await user.type(
      fields.getByLabelText(PERSON.vetoes.text, { exact: false }),
      'nada bobo',
    )
    await user.click(fields.getByRole('button', { name: PERSON.save }))
    const target = fields.getByRole('combobox', { name: /^Diga o quê/ })
    expect(target.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(target)
    const said = document.getElementById(
      target.getAttribute('aria-describedby') ?? '',
    )
    expect(said?.textContent).toBe(
      PERSON.fieldProblem({ field: 'alvo', problem: 'target' }),
    )
    await user.type(target, 'Q')
    expect(target.getAttribute('aria-invalid')).toBeNull()
  })

  it('shows her Notas on the 1 to 10 scale she gives them on', () => {
    const notes = section(PERSON.notes.title)
    expect(notes.textContent).toContain(
      'nota 8 · 30 ago 2025 · Letterboxd (4★)',
    )
  })
})

describe('PersonScreen forms', () => {
  beforeEach(() => {
    show()
  })

  it('changes an Ajuste, starting from the level she has', async () => {
    const user = userEvent.setup()
    const picker = (link: string) =>
      screen.getByRole('group', {
        name: new RegExp(`^${PERSON.adjustments.level(link)}`),
      })
    const cast = picker(PERSON.links.cast)
    expect(
      within(cast).getByRole('radio', { name: PERSON.levels.none }),
    ).toHaveProperty('checked', true)
    expect(
      within(picker(PERSON.links.director)).getByRole('radio', {
        name: PERSON.levels.normal,
      }),
    ).toHaveProperty('checked', true)
    await user.click(
      within(cast).getByRole('radio', { name: PERSON.levels.high }),
    )
    expect(posted(cast.closest('form')!)).toEqual({
      kind: 'adjust',
      link: 'cast',
      level: 'high',
    })
  })

  it('answers an open question about an entity, with a reaction', async () => {
    const question = IARA.openQuestions[0]!
    const user = userEvent.setup()
    // Two questions, two "Responder": the form names its question.
    const region = section(PERSON.questions.title)
    await user.click(within(region).getAllByText(PERSON.questions.answer)[0]!)
    const answer = within(region).getByRole('form', {
      name: `${PERSON.questions.answer}: ${question.text}`,
    })
    await user.type(
      within(answer).getByLabelText(PERSON.questions.answerText('Iara')),
      'não gosta',
    )
    await user.selectOptions(
      within(answer).getByLabelText(PERSON.reaction, { exact: false }),
      'não gosta de',
    )
    expect(posted(answer)).toEqual({
      kind: 'answer',
      question: question.factId,
      text: 'não gosta',
      reaction: 'dislike',
    })
  })
})

describe('PersonScreen forms', () => {
  beforeEach(() => {
    show()
  })

  it('offers no reaction to a question about a tag group', async () => {
    const user = userEvent.setup()
    const region = section(PERSON.questions.title)
    await user.click(within(region).getAllByText(PERSON.questions.answer)[1]!)
    const answer = within(region).getByRole('form', {
      name: `${PERSON.questions.answer}: curte comédia boba?`,
    })
    expect(
      within(answer).queryByLabelText(PERSON.reaction, { exact: false }),
    ).toBeNull()
  })

  it.each([
    [0, 'like', { text: 'curte Terror', reaction: 'like' }],
    [0, 'dislike', { text: 'não curte Terror', reaction: 'dislike' }],
    // A tag group is no Catalog entity: no reaction, the words say it.
    [1, 'like', { text: 'curte comédia boba', reaction: undefined }],
  ] as const)(
    'answers open question %i with one tap: %s',
    (index, reaction, answer) => {
      const question = IARA.openQuestions[index]!
      const word =
        reaction === 'like' ? PERSON.questions.likes : PERSON.questions.dislikes
      const form = screen.getByRole('form', {
        name: `${word}: ${question.text}`,
      })
      expect(posted(form)).toEqual({
        kind: 'answer',
        question: question.factId,
        ...answer,
      })
    },
  )

  it.each([0, 1])('skips open question %i with its subject', (index) => {
    const question = IARA.openQuestions[index]!
    const skip = screen.getByRole('button', {
      name: `${PERSON.questions.skip}: ${question.text}`,
    })
    expect(posted(skip.closest('form')!)).toEqual({
      kind: 'skip',
      text: question.text,
      subject: question.subject,
    })
  })
})

describe('PersonScreen forms', () => {
  beforeEach(() => {
    show()
  })

  it.each([
    ['nunca vê terror', { what: 'veto', id: 'vetos:1' }],
    ['adoro os filmes dela', { what: 'stated', id: 'declarados:1' }],
    ['odeia filme lento', { what: 'report', id: 'relatos:1' }],
    ['Casa Cheia', { what: 'seen', id: 'vistos:1' }],
  ])('removes %s from her file', (label, removed) => {
    const button = screen.getByRole('button', {
      name: PERSON.removeLabel(label),
    })
    expect(posted(button.closest('form')!)).toEqual({
      kind: 'remove',
      ...removed,
    })
  })
})

describe('PersonScreen edit', () => {
  beforeEach(() => {
    show()
  })

  const edit = async (label: string) => {
    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: PERSON.edit.label(label) }),
    )
    return {
      user,
      form: screen.getByRole('form', { name: PERSON.edit.label(label) }),
    }
  }

  it('opens a Declarado filled in its place, and posts the correction', async () => {
    const { user, form } = await edit('adoro os filmes dela')
    const fields = within(form)
    const text = fields.getByLabelText(PERSON.text, { exact: false })
    expect(document.activeElement).toBe(text)
    expect(fields.getByText('Sofia Rangel')).toBeTruthy()
    await user.clear(text)
    await user.type(text, 'adoro a Sofia')
    expect(posted(form)).toEqual({
      kind: 'edit',
      what: 'stated',
      id: 'declarados:1',
      text: 'adoro a Sofia',
      target: 'Q9000018',
      reaction: 'love',
      source: 'questionário',
    })
  })

  it('opens a Veto to a genre with its target picked', async () => {
    const { form } = await edit('nunca vê terror')
    expect(posted(form)).toEqual({
      kind: 'edit',
      what: 'veto',
      id: 'vetos:1',
      text: 'nunca vê terror',
      target: 'Q9001801',
    })
  })

  it('opens a Já visto with its Nota on the 1 to 10 scale, the film fixed', async () => {
    const { form } = await edit('Casa Cheia')
    expect(document.activeElement).toBe(
      within(form).getByRole('radio', { name: RATING_SCALE.option(9) }),
    )
    expect(within(form).getByText(PERSON.edit.filmFixed)).toBeTruthy()
    expect(posted(form)).toEqual({
      kind: 'edit',
      what: 'seen',
      id: 'vistos:1',
      rating: '9/10',
      source: 'conversa com o Dono',
    })
  })

  it('cancels back to the item, the focus on its Editar', async () => {
    const { user } = await edit('odeia filme lento')
    await user.click(screen.getByRole('button', { name: PERSON.edit.cancel }))
    const again = screen.getByRole('button', {
      name: PERSON.edit.label('odeia filme lento'),
    })
    expect(document.activeElement).toBe(again)
  })

  it('marks the result or the group of a Veto, never both', async () => {
    const { user, form } = await edit('nunca vê terror')
    await user.click(within(form).getByRole('radio', { name: 'lento' }))
    expect(within(form).queryByText('Terror')).toBeNull()
    expect(posted(form)).toEqual({
      kind: 'edit',
      what: 'veto',
      id: 'vetos:1',
      text: 'nunca vê terror',
      target: 'slow',
    })
  })

  it('holds an edit with changes: another Editar or Esc says why and keeps it', async () => {
    const { user, form } = await edit('nunca vê terror')
    await user.type(
      within(form).getByLabelText(PERSON.vetoes.text, { exact: false }),
      ' nunca',
    )
    await user.click(
      screen.getByRole('button', { name: PERSON.edit.label('Casa Cheia') }),
    )
    expect(within(form).getByRole('alert').textContent).toBe(PERSON.edit.held)
    expect(
      screen.queryByRole('form', { name: PERSON.edit.label('Casa Cheia') }),
    ).toBeNull()
    await user.keyboard('{Escape}')
    expect(form.isConnected).toBe(true)
  })

  it('brings the Veto’s target back when its group is let go', async () => {
    const { user, form } = await edit('nunca vê terror')
    const lento = within(form).getByRole('radio', { name: 'lento' })
    await user.click(lento)
    await user.click(lento)
    expect(within(form).getByText('Terror')).toBeTruthy()
    expect(posted(form)).toMatchObject({ target: 'Q9001801' })
  })

  it('holds Tirar on another item while an edit has changes', async () => {
    const { user, form } = await edit('nunca vê terror')
    await user.type(
      within(form).getByLabelText(PERSON.vetoes.text, { exact: false }),
      '!',
    )
    await user.click(
      screen.getByRole('button', { name: PERSON.removeLabel('Casa Cheia') }),
    )
    expect(within(form).getByRole('alert').textContent).toBe(PERSON.edit.held)
    expect(
      screen.queryByRole('button', { name: PERSON.removeSure('Casa Cheia') }),
    ).toBeNull()
  })

  it('takes the alert away once the form changes again', async () => {
    const { user, form } = await edit('nunca vê terror')
    const text = within(form).getByLabelText(PERSON.vetoes.text, {
      exact: false,
    })
    await user.type(text, '!')
    await user.keyboard('{Escape}')
    expect(within(form).getByRole('alert')).toBeTruthy()
    await user.type(text, '!')
    expect(within(form).queryByRole('alert')).toBeNull()
  })

  it('leaves a form without changes on Esc', async () => {
    const { user } = await edit('Casa Cheia')
    await user.keyboard('{Escape}')
    expect(
      screen.queryByRole('form', { name: PERSON.edit.label('Casa Cheia') }),
    ).toBeNull()
  })

  it('says which item is open, and keeps the add form out of the way', async () => {
    const { form } = await edit('nunca vê terror')
    expect(
      within(form).getByText(PERSON.edit.heading(PERSON.edit.kinds.veto)),
    ).toBeTruthy()
    expect(within(form).getByText('Terror · 19 nov 2026')).toBeTruthy()
    expect(
      within(section(PERSON.vetoes.title)).queryByText(PERSON.vetoes.add),
    ).toBeNull()
  })

  it('asks before taking an item out', async () => {
    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: PERSON.removeLabel('Casa Cheia') }),
    )
    const sure = screen.getByRole('button', {
      name: PERSON.removeSure('Casa Cheia'),
    })
    expect(document.activeElement).toBe(sure)
    await user.click(screen.getByRole('button', { name: PERSON.removeKeep }))
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: PERSON.removeLabel('Casa Cheia') }),
    )
  })

  it('offers no Editar on what came from an import', () => {
    expect(
      screen.queryByRole('button', { name: PERSON.edit.label('Ótimo') }),
    ).toBeNull()
  })
})

describe('PersonScreen after an edit', () => {
  it('marks the item it saved, not the ficha', () => {
    render(
      <PersonScreen
        slug="iara"
        page={IARA}
        notice="editado"
        spot="vistos"
        saved="vistos:1"
      />,
    )
    const row = screen
      .getByRole('button', { name: PERSON.edit.label('Casa Cheia') })
      .closest('li')!
    expect(within(row).getByRole('status').textContent).toBe(PERSON.edit.saved)
    expect(screen.queryByText(PERSON.notices('Iara').editado)).toBeNull()
  })
})

describe('PersonScreen', () => {
  it('folds with no box of its own, so no card sits in a ficha (#274, #347)', () => {
    const { container } = show()
    const folds = [...container.querySelectorAll('details')]
    expect(folds.length).toBeGreaterThan(0)
    for (const fold of folds)
      expect(fold.className.split(' ')).not.toContain('rounded-field')
  })

  it('shows what came from an import, without a way to remove it', () => {
    show()
    expect(
      screen.queryByRole('button', { name: PERSON.removeLabel('Ótimo') }),
    ).toBeNull()
    expect(screen.getByText(PERSON.imported)).toBeTruthy()
  })

  it('opens with how much the filmes knows of her and one next step', () => {
    show()
    expect(
      screen.getByText('também ia · 1 Nota · 1 Veto · 2 perguntas abertas'),
    ).toBeTruthy()
    // The open questions are right below, with their answers: no button
    // to them, and each starts its line.
    expect(screen.queryByText(PERSON.summary.next)).toBeNull()
    const questions = section(PERSON.questions.title)
    expect(within(questions).getByText('A Iara curte terror?')).toBeTruthy()
    expect(within(questions).getByText('Curte comédia boba?')).toBeTruthy()
    cleanup()
    show({ ...IARA, aliases: [], vetoes: [], openQuestions: [], ratings: [] })
    expect(screen.getByText(PERSON.summary.unknown)).toBeTruthy()
    expect(
      screen
        .getByRole('link', { name: PERSON.summary.steps.import('Iara') })
        .getAttribute('href'),
    ).toBe('/pessoas/iara/importar')
    cleanup()
    // A Pessoa a Dono keeps, without history: rate what she saw (#1101).
    show({
      ...IARA,
      aliases: [],
      vetoes: [],
      openQuestions: [],
      ratings: [],
      ratingMode: true,
    })
    expect(
      screen
        .getAllByRole('link', { name: PERSON.summary.steps.rate('Iara') })[0]
        ?.getAttribute('href'),
    ).toBe('/galeria/avaliar?pessoa=iara')
    expect(
      screen.queryByRole('link', { name: PERSON.summary.steps.import('Iara') }),
    ).toBeNull()
    cleanup()
    show({ ...IARA, openQuestions: [], vetoes: [] })
    expect(
      screen
        .getByRole('link', { name: PERSON.summary.steps.veto('Iara') })
        .getAttribute('href'),
    ).toBe('#acrescentar-veto')
    expect(document.getElementById('acrescentar-veto')).toBeTruthy()
    cleanup()
    // With a Veto already, the step moves on: a film with her (#273).
    show({ ...IARA, openQuestions: [], vetoes: IARA.vetoes })
    expect(
      screen.queryByRole('link', { name: PERSON.summary.steps.veto('Iara') }),
    ).toBeNull()
    expect(
      screen
        .getByRole('link', { name: PERSON.summary.steps.ask('Iara') })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?presentes=bruno%2Ciara')
  })

  it('says what her Notas show she likes, under the counts', () => {
    show({
      ...IARA,
      likes: {
        person: 'iara',
        liked: 3,
        genres: ['Drama', 'Crime'],
        directors: ['Rui Tavares'],
      },
    })
    expect(
      screen.getByText(
        'Pelas Notas, Iara gosta dos gêneros Drama e Crime e da direção de Rui Tavares.',
      ),
    ).toBeTruthy()
    cleanup()
    // The films she liked have no genre: the titles of her highest Notas.
    const none = { person: 'iara', liked: 1, genres: [], directors: [] }
    show({ ...IARA, likes: none })
    expect(screen.getByText('Iara deu nota alta a Fronteira.')).toBeTruthy()
    cleanup()
    show({
      ...IARA,
      likes: none,
      ratings: IARA.ratings!.map((r) => ({ ...r, rating: 3 })),
    })
    expect(screen.queryByText(/^Pelas Notas|nota alta/)).toBeNull()
  })

  it('reads in the order it shows: the Vetos before the Notas, Tirar Pessoa last', () => {
    show()
    const order = [
      section(PERSON.vetoes.title),
      section(PERSON.notes.title),
      document.getElementById('afinar')!,
      document.getElementById('remover-pessoa')!,
    ]
    for (const [before, after] of order
      .slice(0, -1)
      .map((el, i) => [el, order[i + 1]!]))
      expect(
        before.compareDocumentPosition(after) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
  })

  it('folds what fine-tunes her taste into Afinar, after the Vetos', () => {
    show()
    const refine = document.getElementById('afinar') as HTMLDetailsElement
    expect(refine.open).toBe(false)
    for (const title of [
      PERSON.adjustments.title,
      PERSON.stated.title,
      PERSON.reports.title,
    ])
      expect(refine.contains(section(title))).toBe(true)
    expect(refine.contains(section(PERSON.vetoes.title))).toBe(false)
    expect(
      within(section(PERSON.adjustments.title)).getByText(
        PERSON.adjustments.lead('Iara'),
      ),
    ).toBeTruthy()
  })
})

describe('PersonScreen', () => {
  it('says what a form did inside the ficha that posted it, and opens its fold', () => {
    render(
      <PersonScreen
        slug="iara"
        page={IARA}
        notice="gravado"
        spot="declarados"
      />,
    )
    expect(
      within(section(PERSON.stated.title)).getByRole('status').textContent,
    ).toBe(PERSON.savedIn.declarados.gravado)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect((document.getElementById('afinar') as HTMLDetailsElement).open).toBe(
      true,
    )
  })

  it('marks the field the server refused, in its open form', () => {
    render(
      <PersonScreen
        slug="iara"
        page={IARA}
        refusal="pedido"
        spot="vetos"
        problem={{ field: 'alvo', problem: 'target' }}
      />,
    )
    const vetoes = section(PERSON.vetoes.title)
    const said = PERSON.fieldProblem({ field: 'alvo', problem: 'target' })
    expect(within(vetoes).getByRole('alert').textContent).toContain(said)
    const form = within(vetoes).getByRole('form', { name: PERSON.vetoes.add })
    expect(form.closest('details')?.open).toBe(true)
    expect(
      within(form)
        .getByRole('combobox', { name: /^Diga o quê/ })
        .getAttribute('aria-invalid'),
    ).toBe('true')
  })

  it('says "gravado" beside the Ajuste that changed', () => {
    render(
      <PersonScreen
        slug="iara"
        page={IARA}
        notice="ajustado"
        spot="ajuste-cast"
      />,
    )
    const cast = screen.getByRole('group', {
      name: new RegExp(`^${PERSON.adjustments.level(PERSON.links.cast)}`),
    })
    expect(within(cast).getByRole('status').textContent).toContain(
      PERSON.adjustments.saved,
    )
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
})

describe('PersonScreen', () => {
  it('lists the Sessões she was in, with her Satisfação in words', () => {
    show({
      ...IARA,
      sessions: {
        total: 4,
        recent: [
          {
            id: '2026-11-19-bruno-iara',
            date: '2026-11-19',
            chosen: { id: 'tt9000302', title: 'Noite de Estreia' },
            reaction: 1,
          },
        ],
        satisfaction: { value: 0.8, sessions: 3 },
      },
    })
    const sessions = section(PERSON.sessions.title('Iara'))
    expect(
      within(sessions).getByText(PERSON.sessions.satisfaction('Iara', 0.8, 3)),
    ).toBeTruthy()
    expect(
      within(sessions)
        .getByRole('link', { name: /Noite de Estreia/ })
        .getAttribute('href'),
    ).toBe('/sessoes/2026-11-19-bruno-iara')
    expect(
      screen.getByText(/1 Veto · 2 perguntas abertas · 4 Sessões/),
    ).toBeTruthy()
  })

  it('shows the Força of each Declarado', () => {
    show()
    const stated = screen
      .getByText('“adoro os filmes dela”')
      .closest('li') as HTMLElement
    // What it is about, in words, the title the link (the id behind it).
    expect(within(stated).getByText(/^ama/).textContent).toBe(
      'ama Sofia Rangel',
    )
    expect(
      within(stated).getByRole('link', { name: 'Sofia Rangel' }),
    ).toBeTruthy()
    expect(within(stated).queryByText(/específico/)).toBeNull()
    expect(
      within(stated).getByRole('img', { name: 'Força forte' }),
    ).toBeTruthy()
  })
})

describe('PersonScreen', () => {
  it("has no Relato form on the logged-in Dono's own page: what he says is Declarado", () => {
    const own = { ...IARA, person: 'bruno', name: 'Bruno', owner: true }
    render(
      <PersonScreen slug="bruno" page={{ ...own, reports: [] }} tab="afinar" />,
    )
    expect(
      screen.queryByRole('region', { name: PERSON.reports.title }),
    ).toBeNull()
    cleanup()
    // What another Dono told of his taste, he sees, on Meu gosto's Ajustes
    // (#1044); he cannot add to it.
    render(<PersonScreen slug="bruno" page={own} tab="afinar" />)
    const reports = section(PERSON.reports.title)
    expect(within(reports).getByText('“odeia filme lento”')).toBeTruthy()
    expect(within(reports).queryByText(PERSON.reports.add)).toBeNull()
  })

  it('takes a Relato about another Dono, told by the logged-in one', async () => {
    show({ ...IARA, person: 'vera', name: 'Vera', owner: true })
    expect(screen.getByText(PERSON.owner)).toBeTruthy()
    // The sticker sits beside the h1: the heading is her name alone.
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Vera')
    const { user, form } = await open(
      section(PERSON.reports.title),
      PERSON.reports.add,
    )
    const fields = within(form)
    expect(
      fields.getByText(PERSON.sourceHint(PERSON.reports.source('Bruno'))),
    ).toBeTruthy()
    await user.type(fields.getByLabelText(PERSON.text), 'adora suspense')
    expect(posted(form, 'vera')).toEqual({
      kind: 'report',
      text: 'adora suspense',
      target: undefined,
      reaction: undefined,
      source: undefined,
    })
  })

  it.each(PERSON_NOTICES)('says what happened: %s', (notice) => {
    render(<PersonScreen slug="iara" page={IARA} notice={notice} />)
    expect(screen.getByRole('status').textContent).toBe(
      PERSON.notices('Iara')[notice],
    )
  })

  it.each(PERSON_REFUSALS)('says why not: %s', (refusal) => {
    render(<PersonScreen slug="iara" page={IARA} refusal={refusal} />)
    expect(screen.getByRole('alert').textContent).toContain(
      PERSON.refusals('Iara')[refusal],
    )
  })
})

describe('PersonScreen', () => {
  it('offers the downloads again when a CSV did not come', () => {
    render(<PersonScreen slug="iara" page={IARA} refusal="exportar" />)
    const alert = screen.getByRole('alert')
    expect(
      within(alert)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual([
      '/exportar/imdb.csv?pessoa=iara',
      '/exportar/letterboxd.csv?pessoa=iara',
    ])
  })

  it('says when no Pessoa has the name, or the engine cannot run', () => {
    render(<PersonScreen slug="ninguem" page="unknown" />)
    expect(
      screen.getByRole('heading', { level: 1, name: PERSON.unknown.title }),
    ).toBeTruthy()
    expect(
      screen
        .getByRole('link', { name: PERSON.unknown.back })
        .getAttribute('href'),
    ).toBe('/pessoas')
    expect(screen.getAllByRole('link')).toHaveLength(1)
    cleanup()
    render(<PersonScreen slug="iara" page={null} />)
    expect(screen.getByRole('alert').textContent).toContain(PERSON.unavailable)
    expect(screen.queryByRole('form')).toBeNull()
  })

  it('says when there is nothing yet', () => {
    show({
      ...IARA,
      vetoes: [],
      stated: [],
      reports: [],
      seen: [],
      openQuestions: [],
      ratings: null,
    })
    for (const empty of [
      PERSON.vetoes.empty,
      PERSON.stated.empty,
      PERSON.reports.empty,
      PERSON.seen.empty,
      PERSON.notes.noDatabase,
    ])
      expect(screen.getByText(empty)).toBeTruthy()
  })
})

const link = (region: HTMLElement, name: string) =>
  within(region).getByRole('link', { name }).getAttribute('href')

describe('the Notas section', () => {
  it('holds her Notas, her import and her CSV', async () => {
    show()
    const notes = section(PERSON.notes.title)
    expect(link(notes, PERSON.notes.import)).toBe('/pessoas/iara/importar')
    expect(link(notes, PERSON.notes.download)).toBe(
      '/exportar/imdb.csv?pessoa=iara',
    )
    expect(link(notes, PERSON.notes.downloadLetterboxd)).toBe(
      '/exportar/letterboxd.csv?pessoa=iara',
    )
    // Where the CSVs go is for an admin.
    expect(
      within(notes).queryByText(PERSON.notes.movielens(false, 1, IARA.name)),
    ).toBeNull()
    // The rating queue is the logged-in Dono's: not on another's page.
    expect(
      within(notes).queryByRole('link', { name: PERSON.notes.rate }),
    ).toBeNull()
    expect(
      within(notes).queryByRole('link', { name: PERSON.notes.diary }),
    ).toBeNull()
    await userEvent.setup().click(within(notes).getByText(PERSON.notes.list(1)))
    expect(within(notes).getByText(/Fronteira/)).toBeTruthy()
  })

  it('tells an admin where the CSVs go', () => {
    show({ ...IARA, viewer: { person: 'bruno', name: 'Bruno', admin: true } })
    expect(
      within(section(PERSON.notes.title)).getByText(
        PERSON.notes.movielens(false, IARA.ratings?.length ?? 0, IARA.name),
      ),
    ).toBeTruthy()
  })

  it('offers no CSV without a Nota, and says how to get some', () => {
    show({ ...IARA, ratings: [] })
    const notes = section(PERSON.notes.title)
    expect(
      within(notes).queryByRole('link', { name: PERSON.notes.download }),
    ).toBeNull()
    expect(
      within(notes).queryByRole('link', {
        name: PERSON.notes.downloadLetterboxd,
      }),
    ).toBeNull()
    expect(
      within(notes).getByText(PERSON.notes.empty(false, 'Iara')),
    ).toBeTruthy()
  })
})

describe('the Notas section', () => {
  it('is Meu gosto’s first section, with Dar notas beside the glance’s orange next step', () => {
    show({ ...IARA, person: 'bruno', name: 'Bruno', owner: true })
    expect(
      screen.getByRole('heading', { level: 1, name: PERSON.myTaste }),
    ).toBeTruthy()
    const notes = section(PERSON.notes.title)
    expect(link(notes, PERSON.notes.rate)).toBe('/meu-gosto/notas')
    expect(link(notes, PERSON.notes.diary)).toBe('/diario')
    expect(link(notes, PERSON.notes.import)).toBe('/meu-gosto/importar')
    expect(link(notes, PERSON.notes.download)).toBe(
      '/exportar/imdb.csv?pessoa=bruno',
    )
    // No way back to Pessoas: Meu gosto is a tab of its own.
    expect(screen.queryByRole('link', { name: PERSON.back })).toBeNull()
  })
})

const START_OWNER = { ...IARA, person: 'bruno', name: 'Bruno', owner: true }

const MCP_URL = 'https://filmes.example/mcp'

const setupView = (
  state: Partial<Record<SetupStep, 'done' | 'skipped'>> = {},
): SetupView => ({
  ratings: 3,
  needed: 20,
  fewRatings: true,
  steps: SETUP_STEPS.map((step) => ({
    step,
    done: state[step] === 'done',
    skipped: state[step] === 'skipped',
  })),
})

// The connector and the skipped steps are in Dados e apps (#926).
const showMine = (start: MyStart) =>
  render(
    <PersonScreen slug="bruno" page={START_OWNER} start={start} tab="dados" />,
  )

describe('Meu gosto’s start', () => {
  it('always shows the connector’s address, and how to add it', () => {
    showMine({ setup: setupView(), mcpUrl: MCP_URL })
    const connector = section(MY_START.connector.title)
    expect(within(connector).getByText(MCP_URL)).toBeTruthy()
    expect(
      within(connector).getByRole('button', { name: /Copiar endereço/ }),
    ).toBeTruthy()
    expect(within(connector).getByText(MY_START.connector.pending)).toBeTruthy()
    cleanup()
    showMine({ setup: setupView({ connector: 'done' }), mcpUrl: MCP_URL })
    const done = section(MY_START.connector.title)
    expect(within(done).getByText(MCP_URL)).toBeTruthy()
    expect(within(done).getByText(MY_START.connector.done)).toBeTruthy()
  })

  it('resumes a skipped step, even once the home has no guide', async () => {
    showMine({
      setup: setupView({ taste: 'skipped', connector: 'done' }),
      mcpUrl: MCP_URL,
    })
    const skipped = section(MY_START.skipped.title)
    const resume = within(skipped).getByText(MY_START.resume)
    expect(within(skipped).queryByText(/Conector/)).toBeNull()
    await userEvent.setup().click(resume)
    expect(link(skipped, 'Importar')).toBe('/meu-gosto/importar')
    // 3 Notas, below the ruler's minimum: the rating mode (#571).
    expect(link(skipped, 'Avaliar o que já vi')).toBe('/galeria/avaliar')
  })

  it('keeps a skipped connector behind its Retomar, not twice', async () => {
    showMine({ setup: setupView({ connector: 'skipped' }), mcpUrl: MCP_URL })
    expect(
      screen.queryByRole('region', { name: MY_START.connector.title }),
    ).toBeNull()
    const skipped = section(MY_START.skipped.title)
    await userEvent.setup().click(within(skipped).getByText(MY_START.resume))
    expect(within(skipped).getByText(MCP_URL)).toBeTruthy()
  })
})

describe('Meu gosto’s start', () => {
  it('has neither on another Pessoa’s page, nor what the server cannot say', () => {
    render(
      <PersonScreen
        slug="iara"
        page={IARA}
        start={{ setup: setupView({ import: 'skipped' }), mcpUrl: MCP_URL }}
      />,
    )
    expect(
      screen.queryByRole('region', { name: MY_START.connector.title }),
    ).toBeNull()
    expect(
      screen.queryByRole('region', { name: MY_START.skipped.title }),
    ).toBeNull()
    cleanup()
    showMine({ setup: null, mcpUrl: null })
    expect(
      screen.queryByRole('region', { name: MY_START.connector.title }),
    ).toBeNull()
    expect(
      screen.queryByRole('region', { name: MY_START.skipped.title }),
    ).toBeNull()
  })
})

const ADMIN_VIEWER = { person: 'bruno', name: 'Bruno', admin: true }

describe('the Acesso section', () => {
  it('is not there for a Dono who is not admin', () => {
    show()
    expect(screen.queryByRole('region', { name: PERSON.access.title })).toBe(
      null,
    )
  })

  it('gives an admin a Google e-mail field and "Dar acesso"', async () => {
    show({ ...IARA, viewer: ADMIN_VIEWER, access: { email: null } })
    const region = section(PERSON.access.title)
    expect(within(region).getByText(PERSON.access.none)).toBeTruthy()
    const form = within(region).getByRole('form', {
      name: PERSON.access.grant,
    })
    const user = userEvent.setup()
    await user.type(
      within(form).getByLabelText(PERSON.access.email),
      'iara@example.org',
    )
    expect(posted(form)).toEqual({ kind: 'grant', email: 'iara@example.org' })
  })

  it('shows a Dono her e-mail and "Tirar acesso", which asks first', () => {
    show({
      ...IARA,
      owner: true,
      viewer: ADMIN_VIEWER,
      access: { email: 'iara@example.org' },
    })
    const region = section(PERSON.access.title)
    expect(
      within(region).getByText(PERSON.access.owner('iara@example.org')),
    ).toBeTruthy()
    const form = within(region).getByRole('form', {
      name: PERSON.access.revoke,
    })
    expect(form.closest('details')?.open).toBe(false)
    expect(
      within(region).getByText(PERSON.access.revokeWarning('Iara')),
    ).toBeTruthy()
    expect(
      within(form).getByRole('button', {
        name: PERSON.access.revokeConfirm('Iara'),
      }),
    ).toBeTruthy()
    expect(posted(form)).toEqual({ kind: 'revoke' })
  })
})

describe('the Acesso section', () => {
  it("has no Acesso on the admin's own page", () => {
    show({
      ...IARA,
      person: 'bruno',
      name: 'Bruno',
      owner: true,
      viewer: ADMIN_VIEWER,
      access: { email: 'bruno@example.org' },
    })
    expect(
      screen.queryByRole('region', { name: PERSON.access.title }),
    ).toBeNull()
  })
})

describe('Tirar Pessoa', () => {
  const remove = PERSON.removePerson

  const fold = () => document.getElementById('remover-pessoa') as HTMLElement

  it('takes out a Pessoa made by mistake, from a fold that says what goes', () => {
    show()
    const form = within(fold()).getByRole('form', { name: remove.open('Iara') })
    expect((fold() as HTMLDetailsElement).open).toBe(false)
    expect(
      within(fold()).getByText(new RegExp(remove.warning('Iara'))),
    ).toBeTruthy()
    expect(
      within(form).getByRole('button', { name: remove.confirm('Iara') }),
    ).toBeTruthy()
    expect(posted(form)).toEqual({ kind: 'delete' })
  })

  it.each([
    [{ owner: true }, remove.owner('Iara')],
    [
      { sessions: { total: 2, recent: [], satisfaction: null } },
      remove.sessions('Iara', 2),
    ],
    [{ imported: true }, remove.imported('Iara')],
  ])('keeps her, saying why: %j', (change, why) => {
    show({ ...IARA, ...change })
    expect(within(fold()).getByText(why)).toBeTruthy()
    expect(within(fold()).queryByRole('form')).toBeNull()
  })

  it('is not on Meu gosto', () => {
    show({ ...IARA, person: 'bruno', name: 'Bruno', owner: true })
    expect(document.getElementById('remover-pessoa')).toBeNull()
  })
})

const MY_PAGE: PersonPage = {
  ...IARA,
  // Her count and the one goal, as every screen says them (#923).
  progress: { rated: 1, needed: 20 },
  person: 'bruno',
  name: 'Bruno',
  aliases: ['eu'],
  owner: true,
  vetoes: [],
  openQuestions: [],
  adjustments: [],
  seen: [
    {
      film: 'tt9000401',
      title: 'Fronteira',
      rating: 4,
      date: '2026-11-20',
      source: RATING_SCREEN_SOURCE,
      factId: 'vistos:9',
    },
  ],
}

const TEN_RATINGS = Array.from({ length: 10 }, (_, i) => ({
  ...IARA.ratings![0]!,
  filmId: `tt90000${i}`,
  factId: `notas:${i}`,
}))

const glanceSteps = (start: MyStart | undefined, page: PersonPage) => {
  render(<PersonScreen slug="bruno" page={page} start={start} />)
  const name = within(section(PERSON.glance.title))
    .getAllByRole('link')
    .map((a) => a.textContent)
  cleanup()
  return name
}

describe('Meu gosto, her Notas list (#274)', () => {
  it('changes any Nota on Dar notas, and takes out one her file holds', () => {
    const own: PersonPage = {
      ...MY_PAGE,
      ratings: [
        { ...IARA.ratings![0]!, source: 'Trakt de Bruno' },
        {
          ...IARA.ratings![0]!,
          filmId: 'tt9000602',
          title: 'Casa Cheia',
          source: RATING_SCREEN_SOURCE,
          factId: 'vistos:9',
        },
      ],
    }
    render(<PersonScreen slug="bruno" page={own} />)
    const notes = section(PERSON.notes.title)
    expect(
      within(notes)
        .getByRole('link', { name: PERSON.notes.changeLabel('Fronteira') })
        .getAttribute('href'),
    ).toBe('/meu-gosto/notas?filme=tt9000401')
    // The imported one leaves with its import: no Tirar.
    expect(
      within(notes).queryByRole('button', {
        name: PERSON.removeLabel(PERSON.notes.removeWhat('Fronteira')),
      }),
    ).toBeNull()
    expect(
      within(notes).getByRole('button', {
        name: PERSON.removeLabel(PERSON.notes.removeWhat('Casa Cheia')),
      }),
    ).toBeTruthy()
    expect(notes.textContent).toContain('nota 8 · 30 ago 2025 · Trakt')
    expect(notes.textContent).toContain('Dar notas')
  })
})

describe('Meu gosto in the second person', () => {
  it('opens with her taste in one look and one next step', () => {
    render(<PersonScreen slug="bruno" page={MY_PAGE} />)
    const glance = section(PERSON.glance.title)
    expect(screen.getAllByRole('region')[0]).toBe(glance)
    expect(glance.textContent).toContain('1 Nota · faltam 19 para 20')
    expect(
      within(glance).getByRole('link', { name: PERSON.glance.steps.rate }),
    ).toHaveProperty('pathname', '/meu-gosto/notas')
    // "eu" is how he says himself in the chat, not a name to show.
    expect(screen.getByText('Nas Sessões, você é Bruno.')).toBeTruthy()
  })

  it('says she has no Nota yet, with no countdown from zero (#274)', () => {
    render(
      <PersonScreen
        slug="bruno"
        page={{ ...MY_PAGE, ratings: [], progress: { rated: 0, needed: 20 } }}
      />,
    )
    const glance = section(PERSON.glance.title)
    expect(glance.textContent).toContain('Nenhuma Nota ainda')
    expect(glance.textContent).not.toContain('faltam')
  })

  it('says how many of her films wait in the queue, and leads there first', () => {
    render(<PersonScreen slug="bruno" page={MY_PAGE} pending={2} />)
    const notes = section(PERSON.notes.title)
    expect(within(notes).getByText(PERSON.notes.pending(2))).toBeTruthy()
    expect(
      within(notes).getByRole('link', { name: PERSON.notes.resolve }),
    ).toHaveProperty('pathname', '/meu-gosto/fila')
    expect(
      within(section(PERSON.glance.title)).getByRole('link', {
        name: PERSON.glance.steps.queue(2),
      }),
    ).toBeTruthy()
  })

  it('says what her Notas tell of her taste', () => {
    render(
      <PersonScreen
        slug="bruno"
        page={MY_PAGE}
        taste={{
          person: 'bruno',
          liked: 8,
          genres: ['Drama', 'Crime'],
          directors: ['Rui Tavares'],
        }}
      />,
    )
    expect(
      within(section(PERSON.glance.title)).getByText(
        'Pelas suas Notas, você gosta dos gêneros Drama e Crime e da direção de Rui Tavares.',
      ),
    ).toBeTruthy()
  })
})

// Meu gosto in the second person:
it('says a Letterboxd tag in words', () => {
  render(
    <PersonScreen
      slug="bruno"
      page={{
        ...MY_PAGE,
        stated: [{ ...IARA.stated[1]!, text: 'tag: chuva' }],
      }}
      tab="afinar"
    />,
  )
  expect(screen.getByText('Marcou com a tag “chuva”')).toBeTruthy()
  expect(screen.queryByText(/tag: chuva/)).toBeNull()
})

it('shows the empty Já vistos as a slip with its add fold, and says the Ajustes are all normal', () => {
  render(<PersonScreen slug="bruno" page={MY_PAGE} />)
  const seen = section(PERSON.seen.title)
  expect(within(seen).getByText(PERSON.seen.empty)).toBeTruthy()
  expect(within(seen).getByText(PERSON.seen.add)).toBeTruthy()
  // The Ajustes are their own tab (#1044), with the way to Como o app
  // escolhe, which tunes the same elos.
  expect(
    screen.queryByRole('region', { name: PERSON.adjustments.title }),
  ).toBeNull()
  cleanup()
  render(<PersonScreen slug="bruno" page={MY_PAGE} tab="afinar" />)
  expect(
    within(section(PERSON.adjustments.title))
      .getByRole('link', { name: PERSON.adjustments.choice.link })
      .getAttribute('href'),
  ).toBe('/meu-gosto/como-escolhe')
  expect(
    within(section(PERSON.adjustments.title)).getByText(
      PERSON.adjustments.noneChanged,
    ),
  ).toBeTruthy()
  expect(
    within(section(PERSON.adjustments.title)).getByText(
      PERSON.adjustments.ownLead,
    ),
  ).toBeTruthy()
})

it('leaves her site Notas out of Já vistos', () => {
  render(<PersonScreen slug="bruno" page={MY_PAGE} />)
  const seen = section(PERSON.seen.title)
  expect(within(seen).getByText(PERSON.seen.empty)).toBeTruthy()
})

it('lists a film the rating mode marked “Vi, sem nota” among Já vistos (#569)', () => {
  const page: PersonPage = {
    ...MY_PAGE,
    seen: [
      ...MY_PAGE.seen,
      {
        film: 'tt9000702',
        title: 'A Última Estação',
        rating: null,
        date: '2026-11-20',
        source: RATING_SCREEN_SOURCE,
        factId: 'vistos:10',
      },
    ],
  }
  render(<PersonScreen slug="bruno" page={page} />)
  const seen = section(PERSON.seen.title)
  expect(within(seen).getByText('A Última Estação')).toBeTruthy()
  expect(within(seen).queryByText('Fronteira')).toBeNull()
  // Each Já visto opens the film's page (#1039).
  expect(
    within(seen)
      .getByRole('link', { name: 'A Última Estação' })
      .getAttribute('href'),
  ).toBe('/filme/tt9000702')
})

it('names the next step once she has the Notas of the goal (#923)', () => {
  const setup = (done: boolean): MyStart => ({
    mcpUrl: 'https://filmes.example/mcp',
    setup: {
      ratings: 10,
      needed: 20,
      fewRatings: true,
      steps: SETUP_STEPS.map((step) => ({
        step,
        done: step !== 'connector' || done,
        skipped: false,
      })),
    },
  })
  const rated = {
    ...MY_PAGE,
    ratings: TEN_RATINGS,
    progress: { rated: 20, needed: 20 },
  }
  // The connector is not the page's step (#1044): Dados e apps has it.
  expect(glanceSteps(setup(false), rated)).toEqual([PERSON.glance.steps.ask])
  expect(
    glanceSteps(setup(true), { ...rated, openQuestions: IARA.openQuestions }),
  ).toEqual([PERSON.glance.steps.questions])
  expect(glanceSteps(setup(true), rated)).toEqual([PERSON.glance.steps.ask])
})

describe('Meu gosto in the second person', () => {
  it('shows a moved Ajuste, the others in one row, and speaks to her in the notice', () => {
    render(
      <PersonScreen
        slug="bruno"
        page={{
          ...MY_PAGE,
          vetoes: IARA.vetoes,
          adjustments: IARA.adjustments,
        }}
        notice="gravado"
      />,
    )
    expect(screen.getByText(PERSON.notices('Bruno').gravado)).toBeTruthy()
    expect(
      within(screen.getByRole('navigation', { name: PERSON.contents }))
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Vetos 1', 'Declarados 2', 'Relatos 1', 'Ajustes 1'])
    // The Ajustes, Declarados and Relatos are on their own tab (#1044).
    expect(
      within(screen.getByRole('navigation', { name: PERSON.contents }))
        .getByRole('link', { name: 'Ajustes 1' })
        .getAttribute('href'),
    ).toBe('/meu-gosto?aba=afinar#ajustes')
    cleanup()
    render(
      <PersonScreen
        slug="bruno"
        page={{ ...MY_PAGE, adjustments: IARA.adjustments }}
        tab="afinar"
      />,
    )
    expect(
      within(section(PERSON.adjustments.title)).getByText(
        PERSON.adjustments.changed(1),
      ),
    ).toBeTruthy()
  })
})

// The field a Pessoa's form would be refused for, which the page marks
// before the post (#268).
const formOf = (fields: Record<string, string | undefined>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields))
    if (value !== undefined) data.set(name, value)
  return data
}

describe('formProblem', () => {
  it.each([
    [{ acao: 'declarar' }, { field: 'texto', problem: 'required' }],
    [
      { acao: 'relatar', texto: 'x', alvo: 'abc' },
      { field: 'alvo', problem: 'id' },
    ],
    [
      { acao: 'declarar', texto: 'x', reacao: 'love' },
      { field: 'alvo', problem: 'reaction' },
    ],
    [{ acao: 'visto' }, { field: 'filme', problem: 'required' }],
    [
      { acao: 'visto', filme: 'Q1' },
      { field: 'filme', problem: 'film' },
    ],
    [
      { acao: 'visto', filme: 'tt1', nota: '11/10' },
      { field: 'nota', problem: 'rating' },
    ],
    [{ acao: 'vetar' }, { field: 'texto', problem: 'required' }],
    [
      { acao: 'vetar', texto: 'x' },
      { field: 'alvo', problem: 'target' },
    ],
    [
      { acao: 'vetar', texto: 'x', alvo: 'x1' },
      { field: 'alvo', problem: 'id' },
    ],
    [
      { acao: 'vetar', texto: 'x', alvo: 'Q1', grupo: 'slow' },
      { field: 'alvo', problem: 'both' },
    ],
    [
      { acao: 'editar', tipo: 'veto', id: 'vetos:1', texto: '' },
      { field: 'texto', problem: 'required' },
    ],
    [
      { acao: 'editar', tipo: 'seen', id: 'vistos:1', nota: '11/10' },
      { field: 'nota', problem: 'rating' },
    ],
    [
      { acao: 'editar', tipo: 'stated', id: 'declarados:1' },
      { field: 'texto', problem: 'required' },
    ],
    [{ acao: 'responder' }, { field: 'texto', problem: 'required' }],
    [{ acao: 'dar-acesso' }, { field: 'email', problem: 'required' }],
  ])('marks %j', (fields, problem) => {
    expect(formProblem(formOf(fields))).toEqual(problem)
    expect(parseAction(formOf(fields))).toBeNull()
  })

  it.each([
    { acao: 'visto', filme: 'tt1', nota: '10/10' },
    { acao: 'visto', filme: 'tt1', nota: '4,5' },
    { acao: 'vetar', texto: 'x', grupo: 'slow' },
    { acao: 'vetar', texto: 'x', alvo: 'Q1' },
    { acao: 'declarar', texto: 'x', alvo: 'tt1', reacao: 'love' },
    { acao: 'responder', texto: 'sim', pergunta: 'p' },
    { acao: 'dar-acesso', email: 'a@b.c' },
    { acao: 'ajustar', elo: 'cast', nivel: 'low' },
    { acao: 'nada' },
  ])('passes %j', (fields) => {
    expect(formProblem(formOf(fields))).toBeNull()
  })
})

/** Iara on her own page, with nothing said of her taste yet. */
const IARA_OWN: PersonPage = {
  ...IARA,
  viewer: { person: 'iara', name: 'Iara', admin: false },
  vetoes: [],
  adjustments: [],
  stated: [],
  reports: [],
  seen: [],
  openQuestions: [],
}

describe('Meu gosto with little in it', () => {
  it('shows who keeps her, after a claim, and what taking one away did', () => {
    render(
      <PersonScreen
        slug="iara"
        page={{ ...IARA_OWN, keepers: [{ person: 'bruno', name: 'Bruno' }] }}
        notice="cuidador-tirado"
        spot="cuidam"
        tab="conta"
      />,
    )
    const fold = document.getElementById('cuidam')!
    expect(fold.hasAttribute('open')).toBe(true)
    expect(within(fold).getByText('Bruno')).toBeTruthy()
    expect(fold.textContent).toContain(
      PERSON.notices('Iara')['cuidador-tirado'],
    )
  })

  it('has no keepers fold on another Pessoa’s page', () => {
    render(
      <PersonScreen
        slug="iara"
        page={{ ...IARA, keepers: [{ person: 'bruno', name: 'Bruno' }] }}
      />,
    )
    expect(document.getElementById('cuidam')).toBeNull()
  })

  it('says nothing was said, lists no contents and says where her Trakt stands', () => {
    render(<PersonScreen slug="iara" page={IARA_OWN} trakt="disconnected" />)
    expect(screen.getByText(PERSON.glance.nothingSaid)).toBeTruthy()
    expect(
      screen.queryByRole('navigation', { name: PERSON.contents }),
    ).toBeNull()
    const notes = section(PERSON.notes.title)
    expect(notes.textContent).toContain('Trakt não conectado')
    expect(
      within(notes)
        .getByRole('link', { name: 'Conectar o Trakt' })
        .getAttribute('href'),
    ).toBe('/trakt')
  })

  it('says her Trakt is connected, with the way to the connection', () => {
    render(<PersonScreen slug="iara" page={IARA_OWN} trakt="connected" />)
    const notes = section(PERSON.notes.title)
    expect(notes.textContent).toContain('Trakt conectado')
    expect(
      within(notes).getByRole('link', { name: 'ver a conexão' }),
    ).toBeTruthy()
  })

  it('waits for the database before it lists her Notas', () => {
    render(<PersonScreen slug="iara" page={{ ...IARA_OWN, ratings: null }} />)
    expect(screen.getByText(PERSON.notes.noDatabase)).toBeTruthy()
    expect(screen.getByText(PERSON.glance.notes(0))).toBeTruthy()
  })

  it('names a Nota by its film when it has no title, and says how far the previsão misses', async () => {
    render(
      <PersonScreen
        slug="iara"
        page={{
          ...IARA_OWN,
          viewer: { person: 'iara', name: 'Iara', admin: true },
          ratings: [{ ...IARA.ratings![0]!, title: null }],
          predictionError: { meanAbsoluteError: 1.24, films: 30 },
        }}
      />,
    )
    const notes = section(PERSON.notes.title)
    expect(
      within(notes).getByText(PERSON.notes.predictionError(1.24, 30)),
    ).toBeTruthy()
    await userEvent.setup().click(within(notes).getByText(PERSON.notes.list(1)))
    expect(within(notes).getByText('tt9000401')).toBeTruthy()
    expect(
      within(notes).getByText(PERSON.notes.movielens(true, 1, 'Iara')),
    ).toBeTruthy()
  })
})

describe('the taste analysis on the page (#404)', () => {
  it('follows her Notas when the engine has it, and is absent without', () => {
    const { unmount } = show({ ...IARA, tasteAnalysis: ANALYSIS })
    expect(
      section(TASTE_ANALYSIS.title(false, 'Iara')).compareDocumentPosition(
        section(PERSON.notes.title),
      ) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy()
    unmount()

    show(IARA)
    expect(
      screen.queryByRole('region', {
        name: TASTE_ANALYSIS.title(false, 'Iara'),
      }),
    ).toBeNull()
  })
})

describe('the way to her Estatísticas (#620)', () => {
  it('is a link in her Notas, by her slug', () => {
    show(IARA)
    expect(
      within(section(PERSON.notes.title))
        .getByRole('link', { name: PERSON.notes.stats })
        .getAttribute('href'),
    ).toBe('/pessoas/iara/estatisticas')
  })
})

describe('another Pessoa’s Sessões and questions', () => {
  it('says a Sessão chose no film', () => {
    show({
      ...IARA,
      sessions: {
        total: 1,
        recent: [
          {
            id: '2026-11-19-bruno-iara',
            date: '2026-11-19',
            chosen: null,
            reaction: null,
          },
        ],
        satisfaction: null,
      },
    })
    const sessions = section(PERSON.sessions.title('Iara'))
    expect(sessions.textContent).toContain(PERSON.sessions.nothingChosen)
    expect(sessions.textContent).toContain(PERSON.sessions.noReaction('Iara'))
    expect(sessions.textContent).not.toContain(PERSON.sessions.reaction(null))
  })

  it('answers a question with no label by its subject', async () => {
    show({
      ...IARA,
      openQuestions: [{ ...IARA.openQuestions[0]!, label: null }],
    })
    const questions = section(PERSON.questions.title)
    const like = within(questions).getByRole('form', {
      name: `${PERSON.questions.likes}: a Iara curte terror?`,
    })
    expect(posted(like)).toMatchObject({ kind: 'answer', text: 'curte' })
    await userEvent
      .setup()
      .click(within(questions).getByText(PERSON.questions.answer))
    const form = within(questions).getByRole('form', {
      name: `${PERSON.questions.answer}: a Iara curte terror?`,
    })
    expect(within(form).getByText('Q9001801')).toBeTruthy()
  })
})

describe('Meu gosto’s tabs (#926)', () => {
  const regions = () =>
    screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby'))

  it('opens on Gosto, with the tabs under the heading', () => {
    render(<PersonScreen slug="iara" page={IARA_OWN} />)
    const tabs = screen.getByRole('navigation', { name: 'Partes de Meu gosto' })
    expect(
      within(tabs)
        .getByRole('link', { name: 'Gosto' })
        .getAttribute('aria-current'),
    ).toBe('page')
    expect(regions()).toContain('olhada')
    expect(regions()).not.toContain('nome')
  })

  it('has her name in Conta, and Excluir minha conta last', () => {
    render(
      <PersonScreen slug="iara" page={IARA_OWN} tab="conta">
        <section aria-labelledby="bloqueados">
          <h2 id="bloqueados">Bloqueados</h2>
        </section>
      </PersonScreen>,
    )
    expect(screen.getByRole('textbox', { name: 'Nome' })).toHaveProperty(
      'value',
      'Iara',
    )
    expect(regions()).toEqual(['nome', 'bloqueados', 'excluir-conta'])
  })

  it('says the name was saved, in its slip', () => {
    render(
      <PersonScreen
        slug="iara"
        page={IARA_OWN}
        tab="conta"
        spot="nome"
        notice="gravado"
      />,
    )
    expect(within(section('Seu nome')).getByText('Nome salvo.')).toBeTruthy()
  })
})

it('takes a Declarado about a film to its page in the app, an entity to the Wikidata (#1039)', () => {
  render(<PersonScreen slug="iara" page={IARA} />)
  const stated = section(PERSON.stated.title)
  const film = within(stated).getByRole('link', { name: 'O Farol de Areia' })
  expect(film.getAttribute('href')).toBe('/filme/tt9000101')
  expect(film.getAttribute('target')).toBeNull()
  const entity = within(stated).getByRole('link', { name: 'Sofia Rangel' })
  expect(entity.getAttribute('href')).toBe(
    'https://www.wikidata.org/wiki/Q9000018',
  )
  expect(entity.getAttribute('target')).toBe('_blank')
})

describe('the Notas count', () => {
  it('says in one line which of her Notas the big number counts (#1098)', () => {
    expect(PERSON.notes.apart(39, 30, true)).toBe(
      '30 contam na sua escala; mais 9 vieram de uma conversa, de um Relato ou das Perguntas par a par.',
    )
    expect(PERSON.notes.apart(2, 1, false)).toBe(
      '1 conta na escala dela; mais 1 veio de uma conversa, de um Relato ou das Perguntas par a par.',
    )
  })
})
