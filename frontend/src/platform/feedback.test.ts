import {
  replyInput,
  feedbackActionInput,
  quickReactionInput,
} from '#/content/billboard-mutations'
import { command } from '../../test/domain-command'
import {
  type ErrorCode,
  type Outcome,
  type SatisfactionNow,
  type FeedbackResult,
  type ToldFeedback,
  confirmTonight,
  makeEngine,
  recommendSession,
  recordedFeedback,
  sessionTonight,
} from '@filmes/engine'
import { describe, expect, it, vi, test } from 'vite-plus/test'
import { MODEL } from '#/ui/billboard.fixture'
import { cartazPage, replyAction, type Billboards } from './billboard'
import { Notes } from './notes'
import {
  type SessionItem,
  type Sessions,
  feedbackAction,
  feedbackCorrection,
  type Feedback,
  type FeedbackSession,
} from './sessions'
import type { Owner } from './owners'
import { join } from 'node:path'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { quickReactionPath, feedbackPath, sessionPath } from '#/content/paths'
import {
  quickReactionAction,
  quickReactionLink,
  quickReactionPage,
} from './quick-reaction'

const BRUNO = { person: 'bruno' }
const ORIGIN = 'http://localhost'
const ID = '2026-11-20-iara'

const failure = (code: ErrorCode, message = `mensagem de ${code}`) =>
  ({ exitCode: 1, output: { error: { code, message } } }) as Outcome<never>

const SESSION: SessionItem = {
  id: ID,
  date: '2026-11-20',
  request: null,
  attendees: [],
  recommendation: [],
  open: true,
  chosen: null,
  moods: [],
  constraints: [],
  version: 1,
  toTell: true,
  additions: [],
}

const sessions = (list: Outcome<SessionItem[]>): Sessions => ({
  list: async () => list,
  options: async () => failure('missing_database'),
  presets: async () => failure('missing_database'),
  open: async () => failure('missing_database'),
  read: async () => failure('missing_database'),
})

function fake(answer?: Awaited<ReturnType<Billboards['answer']>>) {
  const answered = vi.fn<Billboards['answer']>(
    async () =>
      answer ?? {
        exitCode: 0,
        output: { regenerated: true, note: { warnings: [], addition: null } },
      },
  )
  const billboards: Billboards = {
    model: async () => ({
      exitCode: 0,
      output: { model: MODEL, warnings: ['sem chave do TMDB'] },
    }),
    answer: answered,
  }
  return { billboards, answered }
}

const post = (text: string | null, origin = ORIGIN) => {
  const body = new URLSearchParams()
  if (text !== null) body.append('texto', text)
  return command(replyInput, {
    fields: body,
    headers: { origin },
  })
}

const MARKED = `#cartaz ${ID} v2\n1 tt9000104 · trocar\n`

/** `replyAction` on the Session `ID`, as `owner` (Bruno by default). */
const act = (
  request: ReturnType<typeof post>,
  billboards: Billboards,
  notes = new Notes(),
  owner: typeof BRUNO | null = BRUNO,
) => replyAction(request, owner, ID, billboards, notes, ORIGIN)

describe('replyAction refusing', () => {
  it('sends nothing with no mark, and only for a Dono of this site', async () => {
    const { billboards, answered } = fake()
    for (const text of [null, `#cartaz ${ID} v2\n`])
      expect((await act(post(text), billboards)).to).toBe(
        `/sessoes/${ID}?erro=nada`,
      )
    expect((await act(post(MARKED), billboards, new Notes(), null)).to).toBe(
      '/entrar',
    )
    expect(
      (await act(post(MARKED, 'https://evil.example'), billboards)).status,
    ).toBe(403)
    expect(answered).not.toHaveBeenCalled()
  })

  it.each<[ErrorCode, 'answer' | 'redo', string, boolean]>([
    ['invalid_usage', 'answer', 'texto', false],
    ['closed_session', 'answer', 'fechada', false],
    ['unknown_session', 'answer', 'indisponivel', true],
    ['invalid_usage', 'redo', 'regerar', true],
    ['closed_session', 'redo', 'fechada', false],
  ])('says why: %s at %s', async (code, stage, refusal, logged) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { billboards } = fake({ ...failure(code), stage })
    expect((await act(post(MARKED), billboards)).to).toBe(
      `/sessoes/${ID}?erro=${refusal}`,
    )
    expect(log.mock.calls.length > 0).toBe(logged)
    log.mockRestore()
  })
})

describe('cartazPage', () => {
  it('has the Session, its Cartaz, the note’s reading, and the note’s and the sources’ warnings once', async () => {
    const notes = new Notes()
    const reading = { understood: [], notUnderstood: ['Ana'], ambiguities: [] }
    const token = notes.remember({
      warnings: ['só 1 passou', 'sem chave do TMDB'],
      addition: 'chegou a Ana',
      reading,
    })
    expect(
      await cartazPage(
        ID,
        token,
        sessions({ exitCode: 0, output: [SESSION] }),
        fake().billboards,
        notes,
      ),
    ).toEqual({
      session: SESSION,
      billboard: MODEL,
      warnings: ['só 1 passou', 'sem chave do TMDB'],
      addition: 'chegou a Ana',
      reading,
    })
  })
})

describe('cartazPage when the engine says no', () => {
  it('is unknown, null, or without a Cartaz (logged) when the engine says so', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { billboards } = fake()
    const notes = new Notes()
    expect(
      await cartazPage(
        'x',
        undefined,
        sessions({ exitCode: 0, output: [SESSION] }),
        billboards,
        notes,
      ),
    ).toBe('unknown')
    expect(
      await cartazPage(
        ID,
        undefined,
        sessions(failure('missing_database')),
        billboards,
        notes,
      ),
    ).toBeNull()
    const broken: Billboards = {
      ...billboards,
      model: async () => failure('invalid_data'),
    }
    expect(
      await cartazPage(
        ID,
        'gone',
        sessions({ exitCode: 0, output: [SESSION] }),
        broken,
        notes,
      ),
    ).toEqual({
      session: SESSION,
      billboard: null,
      warnings: [],
      addition: null,
    })
    expect(log).toHaveBeenCalledWith(
      'engine: invalid_data: mensagem de invalid_data',
    )
    log.mockRestore()
  })
})

describe('Notes', () => {
  it('keep nothing to say, and forget after half an hour', () => {
    let now = 0
    const notes = new Notes(() => now)
    expect(notes.remember({ warnings: [], addition: null })).toBeUndefined()
    const token = notes.remember({ warnings: ['a'], addition: null })
    now = 29 * 60 * 1000
    expect(notes.recall(token)).toEqual({ warnings: ['a'], addition: null })
    now = 31 * 60 * 1000
    expect(notes.recall(token)).toBeNull()
    expect(notes.recall(undefined)).toBeNull()
  })

  it('keep at most 200, forgetting the oldest', () => {
    const notes = new Notes(() => 0)
    const first = notes.remember({ warnings: ['0'], addition: null })
    for (let i = 1; i <= 201; i++)
      notes.remember({ warnings: [String(i)], addition: null })
    expect(notes.recall(first)).toBeNull()
  })
})

const FEEDBACK_OWNER: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const feedbackFailure = (code: ErrorCode): Outcome<never> => ({
  exitCode: 1,
  output: { error: { code, message: `mensagem de ${code}` } },
})

const FEEDBACK_SESSION: FeedbackSession = {
  id: '2026-11-20-quim',
  date: '2026-11-20',
  request: null,
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'quim', name: 'Quim', owner: false },
  ],
  recommendation: [{ position: 1, id: 'tt9000101', title: 'O Farol de Areia' }],
  moods: [],
  constraints: [],
  additions: [],
  stars: {},
  earlier: [],
}

const TOLD: ToldFeedback = {
  session: FEEDBACK_SESSION.id,
  chosen: 'tt9000101',
  reactions: [
    { person: 'bruno', rating: 9, report: null, comment: 'lindo' },
    { person: 'quim', rating: null, report: 'disliked', comment: null },
  ],
}

const RECORDED: FeedbackResult = {
  session: {
    id: FEEDBACK_SESSION.id,
    file: `sessions/${FEEDBACK_SESSION.id}.md`,
  },
  chosen: null,
  facts: [],
  withoutReaction: [],
}

/** A Feedback that answers from fixed outcomes, and remembers what it was
 * asked to record. */
function feedbackFake(
  outcomes: {
    sessions?: Outcome<FeedbackSession[]>
    satisfaction?: Outcome<SatisfactionNow>
    record?: Outcome<FeedbackResult>
    told?: Outcome<ToldFeedback | null>
  } = {},
) {
  const record = vi.fn<Feedback['record']>(
    async () => outcomes.record ?? { exitCode: 0, output: RECORDED },
  )
  const feedback: Feedback = {
    sessions: async () =>
      outcomes.sessions ?? { exitCode: 0, output: [FEEDBACK_SESSION] },
    told: async () => outcomes.told ?? { exitCode: 0, output: TOLD },
    satisfaction: async (attendees) =>
      outcomes.satisfaction ?? {
        exitCode: 0,
        output: {
          people: attendees.map((person) => ({
            person,
            satisfaction: null,
            line: null,
          })),
          disagreement: null,
        },
      },
    episodes: async () => ({ exitCode: 0, output: { shows: {} } }),
    record,
  }
  return { feedback, record }
}

const feedbackPost = (
  fields: Record<string, string>,
  origin: string | null = ORIGIN,
) => {
  const body = new URLSearchParams(fields)
  return command(feedbackActionInput, {
    fields: body,
    headers: origin === null ? {} : { origin },
  })
}

const FORM = { filme: 'tt9000101', 'reacao.bruno': 'nota:8' }

/** `feedbackAction` on the Session, as `owner` (Bruno by default). */
const feedbackAct = (
  request: ReturnType<typeof feedbackPost>,
  feedback: Feedback,
  owner: Owner | null = FEEDBACK_OWNER,
) =>
  feedbackAction(
    request,
    FEEDBACK_SESSION.id,
    owner,
    feedback,
    new Notes(),
    ORIGIN,
  )

describe('feedbackAction', () => {
  it('carries a Trakt warning to the closed Session', async () => {
    const warnings = ['Não foi possível concluir o envio ao Trakt.']
    const notes = new Notes()
    const { feedback } = feedbackFake({
      record: { exitCode: 0, output: { ...RECORDED, warnings } },
    })
    const response = await feedbackAction(
      feedbackPost(FORM),
      FEEDBACK_SESSION.id,
      FEEDBACK_OWNER,
      feedback,
      notes,
      ORIGIN,
    )
    const location = new URL(response.to!, ORIGIN)
    expect(location.searchParams.get('feito')).toBe('contada')
    expect(
      notes.recall(location.searchParams.get('nota') ?? undefined)?.warnings,
    ).toEqual(warnings)
  })
})

describe('feedbackAction refusing', () => {
  it('goes back to the form with what the page refused', async () => {
    const { feedback, record } = feedbackFake()
    const response = await feedbackAct(
      feedbackPost({ 'comentario.quim': 'x' }),
      feedback,
    )
    expect(response.to).toBe('/sessoes/2026-11-20-quim/contar?erro=comentario')
    expect(record).not.toHaveBeenCalled()
  })

  it('refuses an episode that is not an IMDb id (#523)', async () => {
    const { feedback, record } = feedbackFake()
    const response = await feedbackAct(
      feedbackPost({ filme: 'tt9050701', 'episodio.tt9050701': 'T1E2' }),
      feedback,
    )
    expect(response.to).toBe('/sessoes/2026-11-20-quim/contar?erro=pedido')
    expect(record).not.toHaveBeenCalled()
  })

  it.each<[ErrorCode, string]>([
    ['closed_session', '/sessoes/2026-11-20-quim?feito=ja-contada'],
    ['unknown_film', '/sessoes/2026-11-20-quim/contar?erro=desconhecido'],
    ['ambiguous_film', '/sessoes/2026-11-20-quim/contar?erro=ambiguo'],
    ['invalid_usage', '/sessoes/2026-11-20-quim/contar?erro=pedido'],
    ['unknown_person', '/sessoes/2026-11-20-quim/contar?erro=pedido'],
    ['unknown_session', '/sessoes/2026-11-20-quim'],
    ['missing_database', '/sessoes/2026-11-20-quim/contar?erro=falha'],
  ])('says why the engine refused %s', async (code, location) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { feedback } = feedbackFake({ record: feedbackFailure(code) })
    const response = await feedbackAct(feedbackPost(FORM), feedback)
    expect(response.to).toBe(location)
    expect(log.mock.calls.length > 0).toBe(code === 'missing_database')
    log.mockRestore()
  })
})

/** The feedback form posted with `fields`, as Bruno, on a fake. */
const search = (fields: Record<string, string>, notes = new Notes()) => {
  const { feedback, record } = feedbackFake()
  const response = feedbackAction(
    feedbackPost(fields),
    FEEDBACK_SESSION.id,
    FEEDBACK_OWNER,
    feedback,
    notes,
    ORIGIN,
  )
  return { response, record }
}
const searched = (location: string | undefined) =>
  new URL(location ?? '', ORIGIN)

describe('the Catálogo search in feedbackAction, with Enter', () => {
  it('Enter with a title not searched yet searches instead of recording', async () => {
    const { response, record } = search({
      filme: 'outro',
      busca: 'fronteira',
      buscado: '',
      tecla: 'enter',
      'reacao.bruno': 'nota:8',
    })
    const location = searched((await response).to)
    expect(location.searchParams.get('buscar')).toBe('fronteira')
    expect(record).not.toHaveBeenCalled()
  })

  it('Enter with the title already searched, or a click on the button, records', async () => {
    const enter = search({
      filme: 'outro',
      busca: 'Café Amargo',
      buscado: 'Café Amargo',
      tecla: 'enter',
      'reacao.bruno': 'nota:8',
    })
    expect((await enter.response).to).toBe(
      '/sessoes/2026-11-20-quim?feito=contada',
    )
    const click = search({
      filme: 'outro',
      busca: 'Café Amargo',
      buscado: '',
      'reacao.bruno': 'nota:8',
    })
    expect((await click.response).to).toBe(
      '/sessoes/2026-11-20-quim?feito=contada',
    )
  })
})

describe('correcting a told Session (#344)', () => {
  it('fills the form with what was told, for a Dono who was there', async () => {
    const { feedback } = feedbackFake()
    const correction = await feedbackCorrection(FEEDBACK_SESSION.id, feedback)
    expect(correction).toMatchObject({
      page: { id: FEEDBACK_SESSION.id },
      film: 'tt9000101',
      draft: {
        bruno: { reaction: 'nota:9', comment: 'lindo' },
        quim: { reaction: 'relato:nao-gostou' },
      },
    })
  })

  it('a Feedback only Como foi wrote is partial, each reaction her own (#1074)', async () => {
    const { feedback } = feedbackFake()
    const told = await feedback.told(FEEDBACK_SESSION.id)
    if (told.exitCode !== 0 || told.output === null) throw new Error('told')
    const { feedback: partial } = feedbackFake({
      told: { exitCode: 0, output: { ...told.output, partial: true } },
    })
    const correction = await feedbackCorrection(FEEDBACK_SESSION.id, partial)
    expect(correction).toMatchObject({
      partial: true,
      page: { theirOwn: ['bruno', 'quim'], partialFilm: told.output.chosen },
    })
    expect(
      await feedbackCorrection(FEEDBACK_SESSION.id, feedback),
    ).not.toHaveProperty('partial')
  })

  it('is unknown to a Dono who was not there, or while the Session is open', async () => {
    const away = {
      ...FEEDBACK_SESSION,
      attendees: FEEDBACK_SESSION.attendees.map((a) => ({
        ...a,
        owner: false,
      })),
    }
    const { feedback: other } = feedbackFake({
      sessions: { exitCode: 0, output: [away] },
    })
    expect(await feedbackCorrection(FEEDBACK_SESSION.id, other)).toBe('unknown')
    const { feedback: open } = feedbackFake({
      told: { exitCode: 0, output: null },
    })
    expect(await feedbackCorrection(FEEDBACK_SESSION.id, open)).toBe('unknown')
  })

  it('records it as a correction and says so on the Session', async () => {
    const { feedback, record } = feedbackFake()
    const response = await feedbackAct(
      feedbackPost({ ...FORM, corrigir: 'sim' }),
      feedback,
    )
    expect(record.mock.calls[0]?.[1]).toMatchObject({ correct: true })
    expect(response.to).toBe(`/sessoes/${FEEDBACK_SESSION.id}?feito=corrigida`)
  })

  it('a refused correction goes back to the correction’s form', async () => {
    const { feedback } = feedbackFake({
      record: feedbackFailure('invalid_usage'),
    })
    const response = await feedbackAct(
      feedbackPost({ ...FORM, corrigir: 'sim' }),
      feedback,
    )
    expect(response.to).toBe(
      `/sessoes/${FEEDBACK_SESSION.id}/contar?erro=pedido&corrigir=sim`,
    )
  })
})

const QUICK_REACTION_ORIGIN = 'https://cinema.example'
const AS = { owner: 'bruno' }

const quickReactionPost = (
  session: string,
  person: string,
  fields: Record<string, string>,
  headers: Record<string, string> = { origin: QUICK_REACTION_ORIGIN },
) =>
  command(quickReactionInput, {
    search: new URL(
      `${QUICK_REACTION_ORIGIN}${quickReactionPath(session, person)}/enviar`,
    ).searchParams,
    headers,
    fields: new URLSearchParams(fields),
  })

/** Bruno's open Session with Teo, and the Como foi link of each. */
async function opened(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
    {},
    AS,
  )
  const keyOf = async (person: string) => {
    const url = await quickReactionLink(
      session.id,
      person,
      engine,
      database,
      QUICK_REACTION_ORIGIN,
    )
    if (url === null) throw new Error('Expected a Como foi link')
    const parsed = new URL(url)
    expect(parsed.pathname).toBe(quickReactionPath(session.id, person))
    return parsed.searchParams.get('chave')!
  }
  /** Bruno confirms the suggested film for tonight. */
  const confirm = async () => {
    const suggested = await fixture.ok(sessionTonight(session.id))
    return fixture.ok(
      confirmTonight({ session: session.id, film: suggested!.film }),
      {},
      AS,
    )
  }
  return { engine, database, id: session.id, keyOf, confirm }
}

test('the Como foi link gives one Presente her Nota in one tap', async () => {
  const fixture = useFixture()
  const { engine, database, id, keyOf, confirm } = await opened(fixture)
  try {
    const teo = await keyOf('teo')
    const page = (person: string, chave: string, on = engine) =>
      quickReactionPage({ session: id, person, chave }, on, database)

    // No film yet: the Dono goes to Contar como foi, Teo waits, with
    // the way back to the Link da Sessão as her (#939).
    const waiting = await page('teo', teo)
    expect(waiting).toMatchObject({ state: 'noFilm', tell: null })
    expect(waiting.state === 'noFilm' && waiting.link).toMatch(
      new RegExp(`^/participar\\?sessao=${id}&chave=.+&presente=teo$`, 'u'),
    )
    expect(await page('bruno', await keyOf('bruno'))).toEqual({
      state: 'noFilm',
      tell: feedbackPath(id),
      link: null,
    })

    const { film, title } = await confirm()
    expect(await page('teo', teo)).toMatchObject({
      state: 'film',
      name: 'Teo',
      film: { id: film, title },
      rating: null,
      session: null,
      // Teo was on the list from the start: no guest's Trazer gosto.
      taste: null,
    })

    const sent = await quickReactionAction(
      quickReactionPost(id, 'teo', { chave: teo, nota: '8' }),
      id,
      'teo',
      engine,
      database,
      QUICK_REACTION_ORIGIN,
    )
    expect(sent.to).toBeDefined()
    expect(sent.to).toBe(`${quickReactionPath(id, 'teo')}?chave=${teo}`)
    expect(await page('teo', teo)).toMatchObject({ state: 'film', rating: 8 })
    expect(await fixture.ok(recordedFeedback(id))).toMatchObject({
      chosen: film,
      reactions: [{ person: 'teo', rating: 8 }],
    })
    // A Dono sees the way to the Session.
    expect(await page('bruno', await keyOf('bruno'))).toMatchObject({
      state: 'film',
      rating: null,
      session: sessionPath(id),
    })

    // Mudar: another Nota replaces hers.
    await quickReactionAction(
      quickReactionPost(id, 'teo', { chave: teo, nota: '6' }),
      id,
      'teo',
      engine,
      database,
      QUICK_REACTION_ORIGIN,
    )
    expect(await page('teo', teo)).toMatchObject({ rating: 6 })
  } finally {
    await engine.dispose()
  }
})

test('a tampered, borrowed or old key is refused', async () => {
  const fixture = useFixture()
  const { engine, database, id, keyOf } = await opened(fixture)
  try {
    const teo = await keyOf('teo')
    const page = (person: string, chave: string, on = engine) =>
      quickReactionPage({ session: id, person, chave }, on, database)
    const expired = { state: 'expired' }
    expect(await page('teo', `${teo.slice(0, -1)}x`)).toEqual(expired)
    expect(await page('bruno', teo)).toEqual(expired)
    expect(await page('teo', 'x')).toEqual(expired)
    expect(
      await quickReactionPage(
        { session: 'nada', person: 'teo', chave: teo },
        engine,
        database,
      ),
    ).toEqual(expired)

    // Valid 14 days from the day it was issued (the fixture's 2026-11-20).
    const on = (day: string) =>
      makeEngine({ ...fixture.vars, FILMES_HOJE: day })
    const later = on('2026-12-04')
    const tooLate = on('2026-12-05')
    try {
      expect(await page('teo', teo, later)).toMatchObject({
        state: 'noFilm',
        tell: null,
      })
      expect(await page('teo', teo, tooLate)).toEqual(expired)
    } finally {
      await later.dispose()
      await tooLate.dispose()
    }

    // A refused key, or another site's form, records nothing.
    const refused = await quickReactionAction(
      quickReactionPost(id, 'teo', {
        chave: `${teo.slice(0, -1)}x`,
        nota: '8',
      }),
      id,
      'teo',
      engine,
      database,
      QUICK_REACTION_ORIGIN,
    )
    expect(refused.to).toBeDefined()
    expect(refused.to).toBe(
      `${quickReactionPath(id, 'teo')}?chave=${teo.slice(0, -1)}x`,
    )
    const elsewhere = await quickReactionAction(
      quickReactionPost(
        id,
        'teo',
        { chave: teo, nota: '8' },
        {
          origin: 'https://elsewhere.example',
        },
      ),
      id,
      'teo',
      engine,
      database,
      QUICK_REACTION_ORIGIN,
    )
    expect(elsewhere.status).toBe(403)
    expect(await fixture.ok(recordedFeedback(id))).toBeNull()
  } finally {
    await engine.dispose()
  }
})

test('Não vi records nothing, and a Nota without a film is refused', async () => {
  const fixture = useFixture()
  const { engine, database, id, keyOf, confirm } = await opened(fixture)
  try {
    const teo = await keyOf('teo')
    const send = (nota: string) =>
      quickReactionAction(
        quickReactionPost(id, 'teo', { chave: teo, nota }),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
    const back = `${quickReactionPath(id, 'teo')}?chave=${teo}`
    // No film yet: nothing to rate.
    expect((await send('8')).to).toBe(`${back}&erro=1`)
    expect((await send('nao-vi')).to).toBe(`${back}&erro=1`)
    await confirm()
    expect((await send('nao-vi')).to).toBe(`${back}&nao-vi=1`)
    expect((await send('11')).to).toBe(`${back}&erro=1`)
    expect(await fixture.ok(recordedFeedback(id))).toBeNull()
  } finally {
    await engine.dispose()
  }
})
