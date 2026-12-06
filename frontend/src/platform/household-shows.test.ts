// The Progresso da Casa in the app (#526): what a Casa's page reads of its
// shows, and its marking forms, over a stand-in engine.
import type { ErrorCode, Outcome } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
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
  const body = new FormData()
  for (const [name, value] of Object.entries(fields))
    for (const one of [value].flat()) body.append(name, one)
  return new Request(`http://localhost/casas/${CASA}/series`, {
    method: 'POST',
    body,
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
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe(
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
    expect(response.headers.get('Location')).toBe(
      `/casas/${CASA}?serie=tt1&resultado=desfeito#continuar-assistindo`,
    )
    expect(calls).toEqual([
      ['unmark', { household: CASA, show: 'tt1', episodes: ['tt11', 'tt12'] }],
    ])
  })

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
    expect(refused.headers.get('Location')).toBe(
      `/casas/${CASA}?serie=tt1&resultado=recusado#continuar-assistindo`,
    )
    expect(unknown.headers.get('Location')).toBe('/casas?erro=casa')
  })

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
