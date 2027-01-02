// @vitest-environment happy-dom
// The playback diagnostic of Operações (#6271): what each answer of the server says on the screen. The answers are the
// test's; that they are the command's is in `scripts/site-login.test.ts`.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { receiveFailures } from '@filmes/finder/failure-report'
import type {
  PlaybackAnswer,
  PlaybackPart,
  PlaybackQuestion,
} from '#/content/operations-page'
import { DiagnosticSection } from './operations-diagnostic'

const code = 'a'.repeat(32)
const ask = vi.fn<(question: PlaybackQuestion) => Promise<PlaybackAnswer>>()

beforeEach(() => {
  ask.mockReset()
  render(<DiagnosticSection ask={ask} />)
})
afterEach(cleanup)

const one = () => within(screen.getByRole('region', { name: 'Uma reprodução' }))
const groups = () =>
  within(screen.getByRole('region', { name: 'Grupos de reproduções' }))

const typed = (text = code) =>
  fireEvent.change(one().getByLabelText(/^Código da reprodução/), {
    target: { value: text },
  })
const look = () =>
  fireEvent.click(one().getByRole('button', { name: 'Ver a reprodução' }))
const compare = () =>
  fireEvent.click(groups().getByRole('button', { name: 'Ver os totais' }))

const part: PlaybackPart = {
  part: 'whole',
  mode: 'phone',
  sample: 'real',
  entries: [
    { type: 'started', trigger: 'play', order: 1, at: 0 },
    { type: 'gap', order: 4, at: 1200 },
    { type: 'effective', file: 2, route: 'debrid', order: 5, at: 1800 },
    {
      type: 'conditions',
      order: 6,
      at: 2000,
      bytesPerSecond: null,
      reserveMs: 0,
      audioAdvancing: null,
      videoAdvancing: false,
      subtitles: true,
    },
  ],
  gaps: [{ from: 2, to: 4 }],
  missing: ['firstByte', 'motion', 'sound', 'termination'],
  cutOff: false,
  silent: false,
}
const cohort = {
  asked: {},
  applied: {},
  dropped: [],
  weeks: [{ from: '2026-11-02', to: '2026-11-08' }],
  withheld: [{ from: '2026-10-26', to: '2026-11-01' }],
  totals: { plays: 40, passed: 35, missed: 5, inconclusive: 0 },
  mayOmit: true,
  minimum: 20,
  step: 5,
} as const

test('asks nothing by itself', () => {
  expect(ask).not.toHaveBeenCalled()
})

test('a play shows what happened in order, what was lost and what nobody measured', async () => {
  ask.mockResolvedValue({ status: 200, parts: [part] })
  typed(`  ${code}\n`)
  look()
  const rows = await one().findAllByRole('row')
  expect(ask).toHaveBeenCalledExactlyOnceWith({ code, controls: false })
  expect(rows.map((row) => row.textContent)).toEqual([
    'NºTempoO que aconteceu',
    '10 sIntenção de assistirAssistir',
    '41,2 sObservações perdidasDa 2 à 4',
    '51,8 sArquivo em usoArquivo 2, debrid',
    '62 sCondiçõesVelocidade: não medida · Reserva: 0 s · Som: não medido · Imagem: parada · Legenda: ligada',
  ])
  const missing = one().getByRole('region', { name: 'Não observado' })
  expect(missing.textContent).toContain('não prova que não aconteceu')
  expect(
    within(missing)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'Primeiro byte',
    'Imagem em movimento',
    'Som',
    'Fim da reprodução',
    'Observações 2 a 4',
  ])
  expect(one().getByRole('status').textContent).toBe(
    'Reprodução encontrada, com 4 registros.',
  )
})

test.each([
  [{ cutOff: true }, /^Interrompida\./, 'sem registrar o fim'],
  [{ silent: true }, /^Parou de dar notícia\./, 'não prova'],
  [{}, /^Sem fim registrado\./, 'pode estar aberta'],
])(
  'a play with no end says what is known of it: %j',
  async (known, name, why) => {
    ask.mockResolvedValue({ status: 200, parts: [{ ...part, ...known }] })
    typed()
    look()
    const told = await one().findByText(name)
    expect(told.textContent).toContain(why)
  },
)

test('a play whose end is known says nothing more of it', async () => {
  const missing = part.missing.filter((name) => name !== 'termination')
  ask.mockResolvedValue({ status: 200, parts: [{ ...part, missing }] })
  typed()
  look()
  await one().findByRole('table')
  expect(
    one().queryByText(/^(Interrompida|Parou de dar|Sem fim registrado)/),
  ).toBeNull()
})

test('the two halves of a Cast stay apart, each with its own clock', async () => {
  ask.mockResolvedValue({
    status: 200,
    parts: [
      { ...part, part: 'sender', mode: 'cast', missing: [], gaps: [] },
      { ...part, part: 'receiver', mode: 'cast', missing: [], gaps: [] },
    ],
  })
  typed()
  look()
  expect(
    await one().findByRole('heading', { name: 'Aparelho que enviou' }),
  ).toBeTruthy()
  expect(one().getByRole('heading', { name: 'Chromecast' })).toBeTruthy()
  expect(one().getByText(/não compare os tempos/i)).toBeTruthy()
  expect(one().getAllByRole('table')).toHaveLength(2)
  // Nothing missing was told, which is not the same as everything went well.
  expect(one().queryByRole('region', { name: 'Não observado' })).toBeNull()
})

test('a code with nothing says the same for unknown, expired and of the other sample', async () => {
  ask.mockResolvedValue({ status: 200, parts: [] })
  typed()
  look()
  const said = await one().findByText(/Nada guardado/)
  expect(said.textContent).toMatch(/não existe.*7 dias.*controle/)
  expect(one().queryByRole('table')).toBeNull()
})

test.each([
  [400, /código inteiro/i],
  [503, /agora/i],
])('a refused code (%i) says why and shows no play', async (status, words) => {
  ask.mockResolvedValue({ status, error: 'any' })
  typed()
  look()
  expect((await one().findByRole('alert')).textContent).toMatch(words)
  expect(one().queryByRole('table')).toBeNull()
})

test('an answer that never came says so, and is reported by its kind alone', async () => {
  const send = vi.fn<(failure: object) => void>()
  onTestFinished(receiveFailures({ send, leaves: async () => true }))
  ask.mockRejectedValue(new TypeError('offline'))
  typed()
  look()
  expect((await one().findByRole('alert')).textContent).toContain('conexão')
  expect(send.mock.calls.map(([failure]) => failure)).toEqual([
    {
      operation: 'page',
      error: expect.objectContaining({ name: 'TypeError' }),
    },
  ])
})

const codeField = () =>
  one().getByLabelText<HTMLInputElement>(/^Código da reprodução/)
const answers = {
  one: { status: 200, parts: [part] },
  groups: { status: 200, cohort },
}
const questions = {
  one: () => {
    typed()
    look()
  },
  groups: compare,
}
/** Neither answer, nor the code. */
const nothingLeft = () => {
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByRole('region', { name: 'Totais' })).toBeNull()
  expect(codeField().value).toBe('')
}

test.each([
  ['one', 'groups', 'a login that ended'],
  ['groups', 'one', 'a login that ended'],
  ['one', 'groups', 'borrowed_profile'],
  ['groups', 'one', 'other_profile'],
] as const)(
  'with the answer of %s open, %s refused for %s takes everything away',
  async (open, asked, why) => {
    const send = vi.fn<(failure: object) => void>()
    onTestFinished(receiveFailures({ send, leaves: async () => true }))
    ask.mockResolvedValueOnce(answers[open])
    questions[open]()
    await screen.findByRole(open === 'one' ? 'table' : 'region', {
      name: open === 'one' ? 'Linha do tempo' : 'Totais',
    })
    if (open === 'groups') typed()

    if (why.endsWith('_profile')) ask.mockRejectedValueOnce(new Error(why))
    else ask.mockResolvedValueOnce({ status: 403, error: 'forbidden' })
    questions[asked]()
    const notice = await screen.findByText(
      why.endsWith('_profile')
        ? /seu perfil não está mais aberto/
        : /Entre de novo com uma Conta/,
    )
    // The banner of the site already announces another profile.
    expect(screen.queryAllByRole('alert')).toHaveLength(
      why.endsWith('_profile') ? 0 : 1,
    )
    nothingLeft()
    expect(notice.closest('[tabindex="-1"]')).toBe(document.activeElement)
    expect(send).not.toHaveBeenCalled()

    // Who signed in again asks as before.
    ask.mockResolvedValueOnce(answers[asked])
    questions[asked]()
    await screen.findByRole(asked === 'one' ? 'table' : 'region', {
      name: asked === 'one' ? 'Linha do tempo' : 'Totais',
    })
    expect(screen.queryByText(notice.textContent)).toBeNull()
  },
)

test.each([
  ['one', 'groups'],
  ['groups', 'one'],
] as const)(
  'an answer of %s still on its way when %s is refused brings nothing back',
  async (slow, asked) => {
    const late = Promise.withResolvers<PlaybackAnswer>()
    ask.mockReturnValueOnce(late.promise)
    questions[slow]()
    ask.mockResolvedValueOnce({ status: 403, error: 'forbidden' })
    questions[asked]()
    await screen.findByRole('alert')
    await act(async () => late.resolve(answers[slow]))
    nothingLeft()
    expect(screen.getByRole('alert')).toBeTruthy()
  },
)

test('a refusal of before she signed in again takes nothing of the new visit', async () => {
  const late = Promise.withResolvers<PlaybackAnswer>()
  ask.mockReturnValueOnce(late.promise)
  compare()
  ask.mockResolvedValueOnce({ status: 403, error: 'forbidden' })
  questions.one()
  await screen.findByRole('alert')
  ask.mockResolvedValueOnce(answers.one)
  questions.one()
  await one().findByRole('table')
  await act(async () => late.resolve({ status: 403, error: 'forbidden' }))
  expect(one().getByRole('table')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('another code takes the last answer away, even one still on its way', async () => {
  const late = Promise.withResolvers<PlaybackAnswer>()
  ask.mockReturnValueOnce(late.promise)
  typed()
  look()
  typed('b'.repeat(32))
  late.resolve({ status: 200, parts: [part] })
  await late.promise
  await Promise.resolve()
  expect(one().queryByRole('table')).toBeNull()
  ask.mockResolvedValue({ status: 200, parts: [part] })
  look()
  expect(await one().findByRole('table')).toBeTruthy()
  typed()
  expect(one().queryByRole('table')).toBeNull()
})

test('the code is kept by no form, history nor address', () => {
  const field = one().getByLabelText(/^Código da reprodução/)
  expect(field.getAttribute('name')).toBeNull()
  expect(field.getAttribute('autocomplete')).toBe('off')
  typed()
  ask.mockResolvedValue({ status: 200, parts: [] })
  look()
  expect(location.href + document.title).not.toContain(code)
})

test('the totals say the group counted, the filters dropped, the weeks and the fixed warning', async () => {
  ask.mockResolvedValue({
    status: 200,
    cohort: {
      ...cohort,
      asked: { mode: 'computer', version: 1151 },
      applied: { mode: 'computer' },
      dropped: ['version'],
    },
  })
  fireEvent.change(groups().getByLabelText('Modo'), {
    target: { value: 'computer' },
  })
  fireEvent.change(groups().getByLabelText(/^Versão/), {
    target: { value: '1151' },
  })
  compare()
  const answer = await groups().findByRole('region', { name: 'Totais' })
  expect(ask).toHaveBeenCalledExactlyOnceWith({
    cohort: { mode: 'computer', version: 1151 },
    controls: false,
  })
  const said = answer.textContent
  expect(said).toContain('Pedido: Reais · Computador · Versão 1151')
  expect(said).toContain('Contado: Reais · Computador')
  expect(said).toContain('Filtro ignorado: Versão 1151.')
  expect(said).toContain('≥ 40')
  // A count rounded down is no zero.
  expect(said).toContain('≥ 0')
  expect(said).toContain('2 nov 2026 a 8 nov 2026')
  expect(said).toContain('26 out 2026 a 1 nov 2026')
  expect(said).toMatch(/Pode haver reproduções.*menos de 20.*toda resposta/)
})

test('no week to tell of is no zero, and the warning stays', async () => {
  ask.mockResolvedValue({
    status: 200,
    cohort: { ...cohort, weeks: [], withheld: cohort.weeks, totals: null },
  })
  compare()
  const answer = await groups().findByRole('region', { name: 'Totais' })
  expect(groups().getByRole('status').textContent).toContain(
    'não quer dizer zero',
  )
  expect(answer.textContent).not.toMatch(/≥|Contado/)
  expect(answer.textContent).toContain('Pode haver reproduções')
})

test.each([
  [400, /versão/i],
  [503, /agora/i],
])('refused totals (%i) say why', async (status, words) => {
  ask.mockResolvedValue({ status, error: 'any' })
  compare()
  expect((await groups().findByRole('alert')).textContent).toMatch(words)
})

test('controls are asked apart from real plays, and the answer says which it is', async () => {
  ask.mockResolvedValue({ status: 200, cohort })
  fireEvent.click(await groups().findByRole('radio', { name: 'Controles' }))
  compare()
  const answer = await groups().findByRole('region', { name: 'Totais' })
  expect(ask).toHaveBeenCalledExactlyOnceWith({ cohort: {}, controls: true })
  expect(answer.textContent).toContain('Contado: Controles')
})

test.each(['one', 'groups'] as const)(
  'the button of %s keeps the focus while it waits and after the network fails, and asks once',
  async (asked) => {
    onTestFinished(
      receiveFailures({ send: () => {}, leaves: async () => true }),
    )
    const late = Promise.withResolvers<PlaybackAnswer>()
    ask.mockReturnValueOnce(late.promise)
    typed()
    const button = (asked === 'one' ? one() : groups()).getByRole('button', {
      name: asked === 'one' ? 'Ver a reprodução' : 'Ver os totais',
    })
    button.focus()
    fireEvent.click(button)
    fireEvent.click(button)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    // A disabled button loses the focus in a browser, which happy-dom keeps.
    expect(button).toHaveProperty('disabled', false)
    await act(async () => late.reject(new TypeError('offline')))
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-disabled')).not.toBe('true')
    expect(ask).toHaveBeenCalledOnce()
  },
)
