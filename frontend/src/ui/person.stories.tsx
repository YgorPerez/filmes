// A Pessoa's page and Meu gosto: her Notas, her start, her taste and its forms.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import type { SetupStep } from '@filmes/engine'
import { expect, userEvent, within } from 'storybook/test'
import { parseAction } from '#/content/person-action'
import { PersonScreen } from './person'

// The screen's own props: the story leaves the server module alone.
type PersonPage = Exclude<
  ComponentProps<typeof PersonScreen>['page'],
  'unknown' | null
>
import { PERSON } from './person.copy'
import { TASTE_ANALYSIS } from './person-taste-analysis.copy'
import { ANALYSIS } from './person-taste-analysis.fixture'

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
  likes: {
    person: 'iara',
    liked: 3,
    genres: ['Drama', 'Crime'],
    directors: ['Rui Tavares'],
  },
}

/** The setup guide's steps, in its order (`SETUP_STEPS`). */
const STEPS: readonly SetupStep[] = ['taste', 'import', 'connector']

const WITH_HISTORY: PersonPage = {
  ...IARA,
  predictionError: { meanAbsoluteError: 1.2, films: 30 },
  ratings: Array.from({ length: 30 }, (_, i) => ({
    filmId: `tt90004${String(i + 1).padStart(2, '0')}`,
    title: i === 0 ? 'Fronteira' : `Filme ${i + 1}`,
    originalTitle: null,
    rating: 3 + (i % 5) / 2,
    date: '2025-08-30',
    source: 'Letterboxd da Iara',
    kind: 'rating',
    factId: `notas:${i + 1}`,
  })),
}

const OWN: PersonPage = {
  ...WITH_HISTORY,
  person: 'bruno',
  name: 'Bruno',
  owner: true,
}

const PREDICTION_ERROR = /a gente errou por 1,2 ponto, em média/

const meta = {
  component: PersonScreen,
  args: { slug: 'iara', page: IARA },
} satisfies Meta<typeof PersonScreen>

export default meta

type Story = StoryObj<typeof meta>

/** The form's action as the server reads it (`parseAction`, the reader the
 * route uses). */
const posted = (form: Element | null, person = 'iara') => {
  if (!(form instanceof HTMLFormElement)) throw new Error('not a form')
  if (form.method !== 'post') throw new Error('the form does not post')
  if (new URL(form.action).pathname !== `/pessoas/${person}/acao`)
    throw new Error(`posts to ${form.action}`)
  return parseAction(new FormData(form))
}

const region = (canvasElement: HTMLElement, name: string) =>
  within(canvasElement).getByRole('region', { name })

/** Opens Afinar, the fold another Pessoa's Declarados, Relatos, way to
 * Como o app escolhe and Acesso sit in. */
const openRefine = (canvasElement: HTMLElement) =>
  userEvent.click(
    canvasElement.ownerDocument.querySelector('#afinar > summary')!,
  )

/** Each item of her file posts its own removal; what came from an import
 * has neither Tirar nor Editar. */
async function removals(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  for (const [label, removed] of [
    ['nunca vê terror', { what: 'veto', id: 'vetos:1' }],
    ['adoro os filmes dela', { what: 'stated', id: 'declarados:1' }],
    ['odeia filme lento', { what: 'report', id: 'relatos:1' }],
    ['Casa Cheia', { what: 'seen', id: 'vistos:1' }],
  ] as const) {
    const button = canvas.getByRole('button', {
      name: PERSON.removeLabel(label),
    })
    await expect(posted(button.closest('form'))).toEqual({
      kind: 'remove',
      ...removed,
    })
  }
  await expect(
    canvas.queryByRole('button', { name: PERSON.removeLabel('Ótimo') }),
  ).toBeNull()
  await expect(
    canvas.queryByRole('button', { name: PERSON.edit.label('Ótimo') }),
  ).toBeNull()
  await expect(canvas.getByText(PERSON.imported)).toBeInTheDocument()
}

/** An open question answered with one tap, or skipped with its subject. A
 * tag group is no Catalog entity: no reaction, the words say it. */
async function openQuestions(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  for (const [index, word, answer] of [
    [0, PERSON.questions.likes, { text: 'curte Terror', reaction: 'like' }],
    [
      0,
      PERSON.questions.dislikes,
      { text: 'não curte Terror', reaction: 'dislike' },
    ],
    [
      1,
      PERSON.questions.likes,
      { text: 'curte comédia boba', reaction: undefined },
    ],
  ] as const) {
    const question = IARA.openQuestions[index]!
    const form = canvas.getByRole('form', { name: `${word}: ${question.text}` })
    await expect(posted(form)).toEqual({
      kind: 'answer',
      question: question.factId,
      ...answer,
    })
  }
  for (const question of IARA.openQuestions) {
    const skip = canvas.getByRole('button', {
      name: `${PERSON.questions.skip}: ${question.text}`,
    })
    await expect(posted(skip.closest('form'))).toEqual({
      kind: 'skip',
      text: question.text,
      subject: question.subject,
    })
  }
}

/** Her Notas slip on another Pessoa's page: Importar e exportar (where the
 * CSVs are now, #1301) and her Estatísticas; the rating queue is not
 * here, nor any CSV. */
async function notesSlip(canvasElement: HTMLElement) {
  const notes = within(region(canvasElement, PERSON.notes.title))
  for (const [name, href] of [
    [PERSON.notes.import, '/pessoas/iara/importar'],
    [PERSON.notes.stats, '/pessoas/iara/estatisticas'],
  ] as const)
    await expect(notes.getByRole('link', { name })).toHaveAttribute(
      'href',
      href,
    )
  await expect(notes.queryByRole('link', { name: /CSV/ })).toBeNull()
  await expect(
    notes.queryByRole('link', { name: PERSON.notes.rate }),
  ).toBeNull()
  // On the 1 to 10 scale she gives them on.
  await expect(region(canvasElement, PERSON.notes.title).textContent).toContain(
    'nota 8 de 10 · 30 ago 2025 · Letterboxd (4★)',
  )
}

/** The page reads in the order it shows, with what fine-tunes her taste
 * folded into Afinar, and no fold with a box of its own (#274, #347). */
async function layout(canvasElement: HTMLElement) {
  const doc = canvasElement.ownerDocument
  const refine = doc.getElementById('afinar') as HTMLDetailsElement
  const order = [
    region(canvasElement, PERSON.vetoes.title),
    region(canvasElement, PERSON.notes.title),
    refine,
    doc.getElementById('remover-pessoa')!,
  ]
  for (const [i, before] of order.slice(0, -1).entries())
    await expect(
      before.compareDocumentPosition(order[i + 1]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  await expect(refine.open).toBe(false)
  for (const title of [PERSON.stated.title, PERSON.reports.title])
    await expect(refine.contains(region(canvasElement, title))).toBe(true)
  await expect(
    refine.contains(region(canvasElement, PERSON.vetoes.title)),
  ).toBe(false)
  // Her elo weights are on her Como o app escolhe (#1300).
  await expect(
    within(refine).getByRole('link', { name: PERSON.choice.link }),
  ).toHaveAttribute('href', '/meu-gosto/como-escolhe?pessoa=iara')
  const folds = [...canvasElement.querySelectorAll('details')]
  await expect(folds.length).toBeGreaterThan(0)
  for (const fold of folds)
    await expect(fold.className.split(' ')).not.toContain('rounded-field')
}

/** A Declarado with its Força, a film leading to its page in the app and
 * an entity to the Wikidata (#1039). */
async function statedSlip(canvasElement: HTMLElement) {
  const stated = within(region(canvasElement, PERSON.stated.title))
  const row = within(stated.getByText('“adoro os filmes dela”').closest('li')!)
  await expect(row.getByText(/^ama/)).toHaveTextContent('ama Sofia Rangel')
  await expect(row.queryByText(/específico/)).toBeNull()
  await expect(
    row.getByRole('img', { name: 'Força forte' }),
  ).toBeInTheDocument()
  // The Força in words is for the screen reader only (#1419).
  await expect(row.queryByText(/Força/)).toBeNull()
  const film = stated.getByRole('link', { name: 'O Farol de Areia' })
  await expect(film).toHaveAttribute('href', '/filme/tt9000101')
  await expect(film).not.toHaveAttribute('target')
  const entity = stated.getByRole('link', { name: 'Sofia Rangel' })
  await expect(entity).toHaveAttribute(
    'href',
    'https://www.wikidata.org/wiki/Q9000018',
  )
  await expect(entity).toHaveAttribute('target', '_blank')
}

/** Tirar Pessoa, for one made by mistake: a closed fold that says what
 * goes. A Dono who is not admin has no Acesso section. */
async function removePerson(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  const fold = canvasElement.ownerDocument.getElementById(
    'remover-pessoa',
  ) as HTMLDetailsElement
  const remove = PERSON.removePerson
  await expect(fold.open).toBe(false)
  await expect(fold.textContent).toContain(remove.warning('Iara'))
  const form = within(fold).getByRole('form', { name: remove.open('Iara') })
  await expect(
    within(form).getByRole('button', { name: remove.confirm('Iara') }),
  ).toBeInTheDocument()
  await expect(posted(form)).toEqual({ kind: 'delete' })
  await expect(
    canvas.queryByRole('region', { name: PERSON.access.title }),
  ).toBeNull()
  await expect(canvasElement.ownerDocument.getElementById('cuidam')).toBeNull()
}

/** Another Pessoa's page as a Dono who keeps her reads it: how much the
 * filmes knows of her, and what each ficha posts. */
export const WhatHerPageHolds: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('também ia · 1 Nota · 1 Veto · 2 perguntas abertas'),
    ).toBeVisible()
    // The open questions are right below, with their answers: no button to
    // them, and each starts its line.
    await expect(canvas.queryByText(PERSON.summary.next)).toBeNull()
    const questions = within(region(canvasElement, PERSON.questions.title))
    await expect(questions.getByText('A Iara curte terror?')).toBeVisible()
    await expect(questions.getByText('Curte comédia boba?')).toBeVisible()
    await expect(
      canvas.getByText(
        'Pelas Notas, Iara gosta dos gêneros Drama e Crime e da direção de Rui Tavares.',
      ),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('region', {
        name: TASTE_ANALYSIS.title(false, 'Iara'),
      }),
    ).toBeNull()
    await removals(canvasElement)
    await openQuestions(canvasElement)
    await notesSlip(canvasElement)
    const notes = within(region(canvasElement, PERSON.notes.title))
    await userEvent.click(notes.getByText(PERSON.notes.list))
    await expect(notes.getByText(/Fronteira/)).toBeVisible()
    await layout(canvasElement)
    await statedSlip(canvasElement)
    await removePerson(canvasElement)
  },
}

export const AnotherPerson: Story = {
  args: { page: WITH_HISTORY },
  play: async ({ canvasElement }) => {
    const notes = within(canvasElement).getByRole('region', {
      name: PERSON.notes.title,
    })
    await expect(within(notes).getByText(PREDICTION_ERROR)).toBeVisible()
    // The CSVs are on Importar e exportar (#1301).
    await expect(
      within(notes).getByRole('link', { name: PERSON.notes.import }),
    ).toHaveAttribute('href', '/pessoas/iara/importar')
    // From the ruler's minimum on, no rating mode for her (#571).
    await expect(
      within(canvasElement).queryByRole('link', {
        name: PERSON.notes.ratingMode('Iara'),
      }),
    ).toBeNull()
  },
}

/** Nothing known of her yet: the step is bringing her history in. */
export const NextStepImport: Story = {
  args: {
    page: { ...IARA, aliases: [], vetoes: [], openQuestions: [], ratings: [] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(PERSON.summary.unknown)).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: PERSON.summary.steps.import('Iara') }),
    ).toHaveAttribute('href', '/pessoas/iara/importar')
    // How to get some Notas.
    const notes = within(region(canvasElement, PERSON.notes.title))
    await expect(
      notes.getByText(PERSON.notes.empty(false, 'Iara')),
    ).toBeVisible()
  },
}

/** Notas and no open question: a Veto is the step while she has none. */
export const NextStepVeto: Story = {
  args: { page: { ...IARA, openQuestions: [], vetoes: [] } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: PERSON.summary.steps.veto('Iara'),
      }),
    ).toHaveAttribute('href', '#acrescentar-veto')
    await expect(
      canvasElement.ownerDocument.getElementById('acrescentar-veto'),
    ).not.toBeNull()
  },
}

/** With a Veto already, the step moves on: a film with her (#273). */
export const NextStepAsk: Story = {
  args: { page: { ...IARA, openQuestions: [] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('link', { name: PERSON.summary.steps.veto('Iara') }),
    ).toBeNull()
    await expect(
      canvas.getByRole('link', { name: PERSON.summary.steps.ask('Iara') }),
    ).toHaveAttribute('href', '/sessoes/nova?presentes=bruno%2Ciara')
  },
}

/** Below the ruler's minimum: the rating mode for her (#571). */
export const AnotherPersonBelowMinimum: Story = {
  args: { page: { ...IARA, ratingMode: true } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: PERSON.notes.ratingMode('Iara'),
      }),
    ).toHaveAttribute('href', '/galeria/avaliar?pessoa=iara')
  },
}

/** Without an account or a history (#1101): the next step is rating
 * what she saw, not bringing a history in. */
export const AnotherPersonWithoutHistory: Story = {
  args: {
    page: {
      ...IARA,
      vetoes: [],
      openQuestions: [],
      ratings: [],
      ratingMode: true,
      imported: false,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getAllByRole('link', {
        name: PERSON.summary.steps.rate('Iara'),
      })[0],
    ).toHaveAttribute('href', '/galeria/avaliar?pessoa=iara')
    await expect(
      canvas.queryByRole('link', {
        name: PERSON.summary.steps.import('Iara'),
      }),
    ).not.toBeInTheDocument()
  },
}

/** A child of 8 with nothing yet (#1222): her age by her name, and the
 * next step rates what she saw from the films of her age. */
export const AnotherPersonChild: Story = {
  args: {
    page: {
      ...IARA,
      vetoes: [],
      openQuestions: [],
      ratings: [],
      ratingMode: true,
      imported: false,
      birthYear: 2017,
      childAge: 8,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(PERSON.summary.child(8), { exact: false }),
    ).toBeVisible()
    await expect(
      canvas.getAllByRole('link', {
        name: PERSON.summary.steps.rate('Iara'),
      })[0],
    ).toHaveAttribute('href', '/galeria/avaliar?classificacao=L&pessoa=iara')
  },
}

/** With her own Escala, what she rates above her median, under the Notas
 * (#404). */
export const AnotherPersonWithTasteAnalysis: Story = {
  args: {
    page: { ...WITH_HISTORY, tasteAnalysis: { ...ANALYSIS, ratings: 30 } },
  },
  play: async ({ canvasElement }) => {
    const analysis = within(canvasElement).getByRole('region', {
      name: TASTE_ANALYSIS.title(false, 'Iara'),
    })
    await expect(analysis).toBeVisible()
    // It follows her Notas.
    await expect(
      analysis.compareDocumentPosition(
        region(canvasElement, PERSON.notes.title),
      ) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy()
  },
}

export const MyTaste: Story = {
  args: {
    slug: 'bruno',
    page: OWN,
    start: {
      setup: {
        ratings: 30,
        needed: 20,
        fewRatings: false,
        steps: STEPS.map((step) => ({
          step,
          done: step === 'taste',
          skipped: step === 'import',
        })),
      },
      mcpUrl: 'https://filmes.example/mcp',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(PREDICTION_ERROR)).toBeVisible()
    await expect(
      canvas.getByRole('heading', { level: 1, name: PERSON.myTaste }),
    ).toBeVisible()
    // Her Notas keep only Dar notas: the Diário, the import and the
    // Estatísticas are Você's rows (#1419).
    const notes = within(region(canvasElement, PERSON.notes.title))
    await expect(
      notes.getByRole('link', { name: PERSON.notes.rate }),
    ).toHaveAttribute('href', '/meu-gosto/notas')
    for (const name of [PERSON.notes.import, PERSON.notes.stats])
      await expect(notes.queryByRole('link', { name })).toBeNull()
    // No way back to Pessoas, and no Tirar Pessoa: Meu gosto is her own.
    await expect(canvas.queryByRole('link', { name: PERSON.back })).toBeNull()
    await expect(
      canvasElement.ownerDocument.getElementById('remover-pessoa'),
    ).toBeNull()
  },
}

/** Two films of her import wait in the queue: the Notas slip says so, and
 * the next step leads there. */
export const MyTasteWithQueue: Story = {
  args: {
    ...MyTaste.args,
    pending: 2,
    taste: {
      person: 'bruno',
      liked: 8,
      genres: ['Drama', 'Crime', 'Romance'],
      directors: ['Helena Prado', 'Rui Tavares'],
    },
  },
  play: async ({ canvasElement }) => {
    const notes = within(region(canvasElement, PERSON.notes.title))
    await expect(notes.getByText(PERSON.notes.pending(2))).toBeVisible()
    await expect(
      notes.getByRole<HTMLAnchorElement>('link', {
        name: PERSON.notes.resolve,
      }).pathname,
    ).toBe('/meu-gosto/fila')
    const glance = within(region(canvasElement, PERSON.glance.title))
    await expect(
      glance.getByRole('link', { name: PERSON.glance.steps.queue(2) }),
    ).toBeVisible()
    // What her Notas tell of her taste, said to her.
    await expect(
      glance.getByText(/^Pelas suas Notas, você gosta dos gêneros Drama, /),
    ).toBeVisible()
  },
}

/** She claimed her Pessoa (#518): Vera, who kept her, still does. */
export const MyTasteWithKeepers: Story = {
  args: {
    ...MyTaste.args,
    page: { ...OWN, keepers: [{ person: 'vera', name: 'Vera' }] },
    spot: 'cuidam',
    tab: 'conta',
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Vera')).toBeVisible()
    const fold = canvasElement.ownerDocument.getElementById('cuidam')!
    await expect(fold).toHaveAttribute('open')
    await expect(within(fold).getByText('Vera')).toBeVisible()
  },
}

/** Taking a keeper away says so in the fold. */
export const MyTasteKeeperTakenAway: Story = {
  args: { ...MyTasteWithKeepers.args, notice: 'cuidador-tirado' },
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.ownerDocument.getElementById('cuidam')?.textContent,
    ).toContain(PERSON.notices('Bruno')['cuidador-tirado'])
  },
}

/** O que você disse (#1300): her Vetos, Declarados and Relatos, where the
 * Ajustes tab was, with the way to Como o app escolhe. */
export const MyTasteSaid: Story = {
  args: { ...MyTaste.args, tab: 'disse' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const title of [PERSON.vetoes.title, PERSON.stated.title])
      await expect(region(canvasElement, title)).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: PERSON.choice.link }),
    ).toHaveAttribute('href', '/meu-gosto/como-escolhe')
    await expect(
      canvas.getByRole('link', { name: 'Você disse' }),
    ).toHaveAttribute('aria-current', 'page')
  },
}

/** Dados, a page of its own reached from Você (#1419): its own title,
 * no tabs of Meu gosto. */
export const MyTasteData: Story = {
  args: { ...MyTaste.args, tab: 'dados' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: PERSON.myDataPage }),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('navigation', { name: 'Partes de Meu gosto' }),
    ).toBeNull()
  },
}

/** Conta, a page of its own reached from Você (#1419). */
export const MyTasteAccount: Story = {
  args: { ...MyTaste.args, tab: 'conta' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: PERSON.accountPage,
      }),
    ).toBeVisible()
  },
}

export const MyTasteWithTrakt: Story = {
  args: { ...MyTaste.args, trakt: 'connected' },
  play: async ({ canvasElement }) => {
    const notes = region(canvasElement, PERSON.notes.title)
    await expect(notes.textContent).toContain('Trakt conectado')
    await expect(
      within(notes).getByRole('link', { name: 'ver a conexão' }),
    ).toBeVisible()
  },
}

export const AdminGrantsAccess: Story = {
  args: {
    page: {
      ...IARA,
      viewer: { person: 'bruno', name: 'Bruno', admin: true },
      access: { email: null },
    },
  },
  play: async ({ canvasElement }) => {
    await openRefine(canvasElement)
    const access = within(region(canvasElement, PERSON.access.title))
    await expect(access.getByText(PERSON.access.none)).toBeVisible()
    const form = access.getByRole('form', { name: PERSON.access.grant })
    await userEvent.type(
      within(form).getByLabelText(PERSON.access.email),
      'iara@example.org',
    )
    await expect(posted(form)).toEqual({
      kind: 'grant',
      email: 'iara@example.org',
    })
  },
}

/** A Dono's page for an admin: her e-mail, and "Tirar acesso" in a fold
 * that asks first. */
export const AdminRevokesAccess: Story = {
  args: {
    page: {
      ...IARA,
      owner: true,
      viewer: { person: 'bruno', name: 'Bruno', admin: true },
      access: { email: 'iara@example.org' },
    },
  },
  play: async ({ canvasElement }) => {
    await openRefine(canvasElement)
    const access = within(region(canvasElement, PERSON.access.title))
    await expect(
      access.getByText(PERSON.access.owner('iara@example.org')),
    ).toBeVisible()
    const form = access.getByRole('form', { name: PERSON.access.revoke })
    await expect(form.closest('details')).not.toHaveAttribute('open')
    await expect(
      access.getByText(PERSON.access.revokeWarning('Iara')),
    ).toBeInTheDocument()
    await expect(
      within(form).getByRole('button', {
        name: PERSON.access.revokeConfirm('Iara'),
      }),
    ).toBeInTheDocument()
    await expect(posted(form)).toEqual({ kind: 'revoke' })
    // A Dono is not taken out: the fold says why, with no form.
    const fold = canvasElement.ownerDocument.getElementById('remover-pessoa')!
    await expect(fold.textContent).toContain(PERSON.removePerson.owner('Iara'))
    await expect(within(fold).queryByRole('form')).toBeNull()
  },
}

export const Empty: Story = {
  args: {
    page: {
      ...IARA,
      vetoes: [],
      stated: [],
      reports: [],
      seen: [],
      openQuestions: [],
      ratings: null,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText(/a gente errou/)).not.toBeInTheDocument()
    for (const empty of [
      PERSON.vetoes.empty,
      PERSON.stated.empty,
      PERSON.reports.empty,
      PERSON.seen.empty,
      PERSON.notes.noDatabase,
    ])
      await expect(canvas.getByText(empty)).toBeInTheDocument()
  },
}

/** What a post did, at the top: every notice is one line of the copy, by
 * its key. */
export const WithNotice: Story = {
  args: { notice: 'criada' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      PERSON.notices('Iara').criada,
    )
  },
}

export const WithRefusal: Story = {
  args: { refusal: 'alvo' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      PERSON.refusals('Iara').alvo,
    )
  },
}

/** A CSV that did not come: the downloads again, in the refusal. */
export const ExportRefused: Story = {
  args: { refusal: 'exportar' },
  play: async ({ canvasElement }) => {
    const alert = within(canvasElement).getByRole('alert')
    await expect(
      within(alert)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual([
      '/exportar/imdb.csv?pessoa=iara',
      '/exportar/letterboxd.csv?pessoa=iara',
    ])
  },
}

/** A Declarado saved: the Afinar fold opens on the ficha that posted, which
 * says it (#273). */
export const SavedInPlace: Story = {
  args: { notice: 'gravado', spot: 'declarados' },
  play: async ({ canvasElement }) => {
    const stated = within(canvasElement).getByRole('region', {
      name: PERSON.stated.title,
    })
    await expect(within(stated).getByRole('status')).toBeVisible()
    await expect(within(stated).getByRole('status')).toHaveTextContent(
      PERSON.savedIn.declarados.gravado,
    )
    await expect(within(canvasElement).getAllByRole('status')).toHaveLength(1)
    await expect(
      canvasElement.ownerDocument.getElementById('afinar'),
    ).toHaveAttribute('open')
  },
}

/** A Veto refused without the JavaScript: its form open, the field marked. */
export const RefusedField: Story = {
  args: {
    refusal: 'pedido',
    spot: 'vetos',
    problem: { field: 'alvo', problem: 'target' },
  },
  play: async ({ canvasElement }) => {
    const vetoes = within(region(canvasElement, PERSON.vetoes.title))
    await expect(vetoes.getByRole('alert')).toHaveTextContent(
      PERSON.fieldProblem({ field: 'alvo', problem: 'target' }),
    )
    const form = vetoes.getByRole('form', { name: PERSON.vetoes.add })
    await expect(form.closest('details')).toHaveAttribute('open')
    await expect(
      within(form).getByRole('combobox', { name: /^Diga o quê/ }),
    ).toHaveAttribute('aria-invalid', 'true')
  },
}

/** A Veto open for editing (#330): its form filled in its place. */
export const EditingVeto: Story = {
  args: { editing: 'vetos:1' },
  play: async ({ canvasElement }) => {
    const form = within(canvasElement).getByRole('form', {
      name: PERSON.edit.label('nunca vê terror'),
    })
    await expect(form).toBeVisible()
  },
}

/** A Já visto open for editing: the film fixed, its Nota and Fonte. */
export const EditingSeen: Story = {
  args: { editing: 'vistos:1' },
}

/** A Já visto just edited: marked in its place, its own date, then the
 * day of the edit. */
export const EditedItem: Story = {
  args: {
    notice: 'editado',
    spot: 'vistos',
    saved: 'vistos:1',
    page: {
      ...IARA,
      seen: IARA.seen.map((s) => ({ ...s, rating: 4, edited: '2026-11-27' })),
    },
  },
  // The item it saved is marked, not the ficha.
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const row = canvas
      .getByRole('button', { name: PERSON.edit.label('Casa Cheia') })
      .closest('li')!
    await expect(within(row).getByRole('status')).toHaveTextContent(
      PERSON.edit.saved,
    )
    await expect(canvas.queryByText(PERSON.notices('Iara').editado)).toBeNull()
  },
}

/** A Pessoa who went to Sessões: the latest, and how she came out. */
export const WithSessions: Story = {
  args: {
    page: {
      ...IARA,
      sessions: {
        total: 5,
        recent: [
          {
            id: '2026-11-19-bruno-iara',
            date: '2026-11-19',
            chosen: { id: 'tt9000302', title: 'Noite de Estreia' },
            reaction: 1,
          },
          {
            id: '2026-11-12-bruno-iara',
            date: '2026-11-12',
            chosen: { id: 'tt9000401', title: 'Fronteira' },
            reaction: 0.3,
          },
          {
            id: '2026-11-05-bruno-iara',
            date: '2026-11-05',
            chosen: null,
            reaction: null,
          },
        ],
        satisfaction: { value: 0.65, sessions: 2 },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const sessions = region(canvasElement, PERSON.sessions.title('Iara'))
    await expect(
      within(sessions).getByText(PERSON.sessions.satisfaction('Iara', 0.65, 2)),
    ).toBeVisible()
    await expect(
      within(sessions).getByRole('link', { name: /Noite de Estreia/ }),
    ).toHaveAttribute('href', '/sessoes/2026-11-19-bruno-iara')
    await expect(
      canvas.getByText(/1 Veto · 2 perguntas abertas · 5 Sessões/),
    ).toBeVisible()
    // The Sessão that chose no film says so, with no reaction of hers.
    await expect(sessions.textContent).toContain(PERSON.sessions.nothingChosen)
    await expect(sessions.textContent).not.toContain(
      PERSON.sessions.reaction(null),
    )
    // She was in Sessões: she is not taken out, and the fold says why.
    const fold = canvasElement.ownerDocument.getElementById('remover-pessoa')!
    await expect(fold.textContent).toContain(
      PERSON.removePerson.sessions('Iara', 5),
    )
    await expect(within(fold).queryByRole('form')).toBeNull()
  },
}

/** One Sessão, which chose no film: nothing she thought of any yet. */
export const OneSessionNoFilm: Story = {
  args: {
    page: {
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
    },
  },
  play: async ({ canvasElement }) => {
    const sessions = region(canvasElement, PERSON.sessions.title('Iara'))
    await expect(sessions.textContent).toContain(PERSON.sessions.nothingChosen)
    await expect(sessions.textContent).toContain(
      PERSON.sessions.noReaction('Iara'),
    )
    await expect(sessions.textContent).not.toContain(
      PERSON.sessions.reaction(null),
    )
  },
}

export const Unknown: Story = {
  args: { slug: 'ninguem', page: 'unknown' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: PERSON.unknown.title }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: PERSON.unknown.back }),
    ).toHaveAttribute('href', '/pessoas')
    await expect(canvas.getAllByRole('link')).toHaveLength(1)
  },
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      PERSON.unavailable,
    )
    await expect(canvas.queryByRole('form')).toBeNull()
  },
}
