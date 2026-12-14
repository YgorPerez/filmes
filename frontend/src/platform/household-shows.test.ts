import { householdShowsInput } from '#/content/household-inputs'
import { command } from '../../test/domain-command'
// The Progresso da Casa in the app (#526): what a Casa's page reads of its
// shows, and its marking forms, over a stand-in engine.
import { makeEngine, type ErrorCode, type Outcome } from '@filmes/engine'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  householdShelfFromEngine,
  householdShowAction,
  householdShowsOf,
  type HouseholdShelf,
} from './household-shows'

const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}
const ORIGIN = 'http://localhost'
const CASA = 'casa-do-bruno'

const ok = <A>(output: A): Outcome<A> => ({ exitCode: 0, output })
const failure = (code: ErrorCode): Outcome<never> => ({
  exitCode: 1,
  output: { error: { code, message: code } },
})

const ep = (episode: string, season: number, number: number) => ({
  episode,
  season,
  number,
  code: `T${String(season)}E${String(number)}`,
  title: episode,
})

const VILA = [ep('tt11', 1, 1), ep('tt12', 1, 2), ep('tt13', 2, 1)]

const progress = (household: string) =>
  ok({
    household,
    shows: [
      {
        show: 'tt1',
        title: 'Vila Serena',
        last: VILA[0]!,
        next: VILA[1]!,
        date: '2026-11-10',
        source: 'pela Casa',
        by: 'bruno',
      },
    ],
    finished: [
      {
        show: 'tt2',
        title: 'Estação Norte',
        last: ep('tt21', 1, 1),
        next: null,
        date: '2026-10-01',
        source: 'Sessão 2026-10-01-iara',
        by: null,
      },
    ],
  })

function fakeShelf(overrides: Partial<HouseholdShelf> = {}) {
  const calls: unknown[] = []
  const shelf: HouseholdShelf = {
    progress: async (household) => progress(household),
    episodes: async (show) =>
      ok({ show, title: 'Vila Serena', episodes: VILA }),
    covers: async (ids) =>
      Object.fromEntries(ids.map((id) => [id, `https://img/${id}.jpg`])),
    mark: async (input) => {
      calls.push(['mark', input])
      return ok({ marked: [VILA[1]!] })
    },
    unmark: async (input) => {
      calls.push(['unmark', input])
      return ok({})
    },
    today: async () => '2026-11-20',
    ...overrides,
  }
  return { shelf, calls }
}

const post = (fields: Record<string, string | string[]>) => {
  const body = new URLSearchParams()
  for (const [name, value] of Object.entries(fields))
    for (const one of [value].flat()) body.append(name, one)
  return command(householdShowsInput, {
    fields: body,
    headers: { origin: ORIGIN },
  })
}

describe('householdShowsOf', () => {
  it('gives the Casa’s shows in progress with their episodes, and the finished ones', async () => {
    expect(await householdShowsOf(CASA, fakeShelf().shelf)).toEqual({
      household: CASA,
      watching: [
        {
          show: 'tt1',
          title: 'Vila Serena',
          cover: 'https://img/tt1.jpg',
          last: VILA[0],
          next: VILA[1],
          episodes: VILA,
        },
      ],
      finished: [
        {
          show: 'tt2',
          title: 'Estação Norte',
          cover: 'https://img/tt2.jpg',
          last: ep('tt21', 1, 1),
        },
      ],
    })
  })

  it('is null when the engine cannot say, and offers the next episode alone without the list', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = fakeShelf({ progress: async () => failure('internal') })
    expect(await householdShowsOf(CASA, down.shelf)).toBeNull()
    expect(log).toHaveBeenCalled()
    const noList = fakeShelf({ episodes: async () => failure('internal') })
    const shows = await householdShowsOf(CASA, noList.shelf)
    expect(shows?.watching[0]?.episodes).toEqual([VILA[1]])
    log.mockRestore()
  })

  it('is null for a Casa she is not in', async () => {
    const { shelf } = fakeShelf({
      progress: async () => failure('unknown_household'),
    })
    expect(await householdShowsOf(CASA, shelf)).toBeNull()
  })
})

describe('householdShowAction', () => {
  it('"Vimos" marks the next episode today and goes back with the undo', async () => {
    const { shelf, calls } = fakeShelf()
    const response = await householdShowAction(
      post({ serie: 'tt1', ate: 'tt12', agora: 'sim' }),
      CASA,
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(response.to).toBeDefined()
    expect(response.to).toBe(
      `/casas/${CASA}?serie=tt1&resultado=marcado&marcados=tt12#continuar-assistindo`,
    )
    expect(calls).toEqual([
      [
        'mark',
        { household: CASA, show: 'tt1', upTo: 'tt12', date: '2026-11-20' },
      ],
    ])
  })

  it('undoes a marking', async () => {
    const { shelf, calls } = fakeShelf()
    const response = await householdShowAction(
      post({ acao: 'desfazer', serie: 'tt1', episodio: ['tt11', 'tt12'] }),
      CASA,
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(response.to).toBe(
      `/casas/${CASA}?serie=tt1&resultado=desfeito#continuar-assistindo`,
    )
    expect(calls).toEqual([
      ['unmark', { household: CASA, show: 'tt1', episodes: ['tt11', 'tt12'] }],
    ])
  })
})

describe('householdShowAction refusals', () => {
  it('says a refusal, and sends a Casa she cannot see to the list', async () => {
    const refused = await householdShowAction(
      post({ serie: 'tt1', ate: 'tt12' }),
      CASA,
      BRUNO,
      fakeShelf({ mark: async () => failure('invalid_usage') }).shelf,
      ORIGIN,
    )
    const unknown = await householdShowAction(
      post({ serie: 'tt1', ate: 'tt12' }),
      CASA,
      BRUNO,
      fakeShelf({ mark: async () => failure('unknown_household') }).shelf,
      ORIGIN,
    )
    expect(refused.to).toBe(
      `/casas/${CASA}?serie=tt1&resultado=recusado#continuar-assistindo`,
    )
    expect(unknown.to).toBe('/casas?erro=casa')
  })

  it('goes back to the Casa on a form it cannot read, and says a refused undo', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { shelf, calls } = fakeShelf({
      unmark: async () => failure('invalid_usage'),
    })
    const unread = await householdShowAction(
      post({ serie: 'tt1' }),
      CASA,
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(unread.to).toBe(`/casas/${CASA}`)
    const refused = await householdShowAction(
      post({ acao: 'desfazer', serie: 'tt1', episodio: 'tt11' }),
      CASA,
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(refused.to).toBe(
      `/casas/${CASA}?serie=tt1&resultado=recusado#continuar-assistindo`,
    )
    expect(calls).toEqual([])
    log.mockRestore()
  })
})

describe('householdShowAction login', () => {
  it('refuses without a Dono', async () => {
    const { shelf, calls } = fakeShelf()
    const response = await householdShowAction(
      post({ serie: 'tt1', ate: 'tt12' }),
      CASA,
      null,
      shelf,
      ORIGIN,
    )
    expect(response.status).not.toBe(200)
    expect(calls).toEqual([])
  })
})

describe('the Casa’s shows over the engine', () => {
  // Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713.
  const VILA = 'tt9050701'

  const useFixtureShelf = (owner = 'bruno') => {
    const engine = makeEngine(useFixture().vars)
    onTestFinished(() => engine.dispose())
    return householdShelfFromEngine(engine, owner)
  }

  it('"Vimos" marks the Casa’s next episode, the section moves on, and the undo takes it back', async () => {
    const shelf = useFixtureShelf()
    expect(await householdShowsOf(CASA, shelf)).toEqual({
      household: CASA,
      watching: [],
      finished: [],
    })
    const marked = await householdShowAction(
      post({ serie: VILA, ate: 'tt9050712', agora: 'sim' }),
      CASA,
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(marked.to).toBe(
      `/casas/${CASA}?serie=${VILA}&resultado=marcado&marcados=tt9050711%2Ctt9050712#continuar-assistindo`,
    )
    const shows = await householdShowsOf(CASA, shelf)
    expect(shows?.watching).toEqual([
      expect.objectContaining({
        show: VILA,
        title: 'Vila Serena',
        last: expect.objectContaining({ code: 'T1E2' }),
        next: expect.objectContaining({ code: 'T2E1' }),
      }),
    ])

    const undone = await householdShowAction(
      post({
        acao: 'desfazer',
        serie: VILA,
        episodio: ['tt9050711', 'tt9050712'],
      }),
      CASA,
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(undone.to).toContain('resultado=desfeito')
    expect((await householdShowsOf(CASA, shelf))?.watching).toEqual([])
  })

  it('is null for a Dono outside the Casa', async () => {
    expect(await householdShowsOf(CASA, useFixtureShelf('vera'))).toBeNull()
  })
})
