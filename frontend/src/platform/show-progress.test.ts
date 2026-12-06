// Continuar assistindo (#520): what the home and her page read of her shows,
// and the marking forms, over a stand-in engine.
import { makeEngine, type Outcome } from '@filmes/engine'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  showAction,
  showShelfFromEngine,
  showsOf,
  type ShowShelf,
} from './show-progress'

const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}
const ORIGIN = 'http://localhost'

const ok = <A>(output: A): Outcome<A> => ({ exitCode: 0, output })
const DOWN: Outcome<never> = {
  exitCode: 1,
  output: { error: { code: 'missing_data', message: 'sem dados' } },
}

const ep = (
  episode: string,
  season: number,
  number: number,
  title: string,
) => ({
  episode,
  season,
  number,
  code: `T${String(season)}E${String(number)}`,
  title,
})

const VILA = [
  ep('tt11', 1, 1, 'Chegada'),
  ep('tt12', 1, 2, 'A Maré Volta'),
  ep('tt13', 2, 1, 'Inverno'),
]

function fakeShelf(overrides: Partial<ShowShelf> = {}) {
  const calls: unknown[] = []
  const shelf: ShowShelf = {
    progress: async (person) =>
      ok({
        person,
        shows: [
          {
            show: 'tt1',
            title: 'Vila Serena',
            last: VILA[0]!,
            next: VILA[1]!,
            watched: 1,
            date: '2026-11-10',
          },
        ],
        finished: [
          {
            show: 'tt2',
            title: 'Estação Norte',
            last: ep('tt21', 1, 1, 'Plataforma'),
            watched: 1,
            date: '2026-10-01',
          },
        ],
      }),
    episodes: async (show) =>
      ok({ show, title: 'Vila Serena', episodes: VILA }),
    covers: async (ids) =>
      Object.fromEntries(ids.map((id) => [id, `https://img/${id}.jpg`])),
    mark: async (input) => {
      calls.push(['mark', input])
      return ok({ marked: [VILA[0]!, VILA[1]!] })
    },
    today: async () => '2026-11-20',
    unmark: async (input) => {
      calls.push(['unmark', input])
      return ok({ removed: input.episodes })
    },
    ...overrides,
  }
  return { shelf, calls }
}

const post = (
  fields: Record<string, string | string[]>,
  origin: string | null = ORIGIN,
) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields))
    for (const one of [value].flat()) body.append(name, one)
  return new Request('http://localhost/series/marcar', {
    method: 'POST',
    body,
    headers: origin === null ? {} : { origin },
  })
}

describe('showsOf', () => {
  it('gives her shows in progress with their episodes and covers, and the finished ones', async () => {
    const shows = await showsOf('bruno', fakeShelf().shelf)
    expect(shows).toEqual({
      person: 'bruno',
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
          last: ep('tt21', 1, 1, 'Plataforma'),
        },
      ],
    })
  })

  it('is null when the engine cannot say', async () => {
    const { shelf } = fakeShelf({ progress: async () => DOWN })
    expect(await showsOf('bruno', shelf)).toBeNull()
  })

  it('offers the next episode alone when the episodes do not come', async () => {
    const { shelf } = fakeShelf({ episodes: async () => DOWN })
    const shows = await showsOf('bruno', shelf)
    expect(shows?.watching[0]?.episodes).toEqual([VILA[1]])
  })
})

describe('showAction', () => {
  it('marks up to the episode as the Dono and goes back home with the undo', async () => {
    const { shelf, calls } = fakeShelf()
    const response = await showAction(
      post({ pessoa: 'bruno', serie: 'tt1', ate: 'tt12', voltar: 'inicio' }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe(
      '/?serie=tt1&resultado=marcado&marcados=tt11%2Ctt12#continuar-assistindo',
    )
    expect(calls).toEqual([
      [
        'mark',
        {
          person: 'bruno',
          show: 'tt1',
          upTo: 'tt12',
          author: { name: 'Bruno', email: 'bruno@example.org' },
        },
      ],
    ])
  })

  it('goes back to the show’s page, at its seasons, from there (#529)', async () => {
    const { shelf } = fakeShelf()
    const response = await showAction(
      post({ pessoa: 'bruno', serie: 'tt1', ate: 'tt12', voltar: 'titulo' }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(response.headers.get('Location')).toBe(
      '/serie/tt1?serie=tt1&resultado=marcado&marcados=tt11%2Ctt12#temporadas',
    )
  })

  it('dates the episode today when it is "Vi", the one just watched', async () => {
    const { shelf, calls } = fakeShelf()
    await showAction(
      post({ pessoa: 'bruno', serie: 'tt1', ate: 'tt12', agora: 'sim' }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(calls).toEqual([
      ['mark', expect.objectContaining({ upTo: 'tt12', date: '2026-11-20' })],
    ])
  })

  it('undoes on her page: another Pessoa, or Meu gosto for the Dono', async () => {
    const { shelf, calls } = fakeShelf()
    const other = await showAction(
      post({
        acao: 'desfazer',
        pessoa: 'iara',
        serie: 'tt1',
        episodio: ['tt11', 'tt12'],
      }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(other.headers.get('Location')).toBe(
      '/pessoas/iara?serie=tt1&resultado=desfeito#continuar-assistindo',
    )
    expect(calls[0]).toEqual([
      'unmark',
      expect.objectContaining({ person: 'iara', episodes: ['tt11', 'tt12'] }),
    ])
    const own = await showAction(
      post({
        acao: 'desfazer',
        pessoa: 'bruno',
        serie: 'tt1',
        episodio: 'tt11',
      }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(own.headers.get('Location')).toMatch(/^\/meu-gosto\?/)
  })

  it('comes back refused when the form or the engine says no', async () => {
    const { shelf, calls } = fakeShelf({ mark: async () => DOWN })
    const failed = await showAction(
      post({ pessoa: 'bruno', serie: 'tt1', ate: 'tt12', voltar: 'inicio' }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(failed.headers.get('Location')).toBe(
      '/?serie=tt1&resultado=recusado#continuar-assistindo',
    )
    const wrong = await showAction(
      post({ pessoa: 'bruno', serie: 'tt1', ate: 'T2E1' }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(wrong.headers.get('Location')).toBe('/meu-gosto')
    expect(calls).toEqual([])
  })

  it('says a refused undo, and goes home with no Pessoa in the form', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { shelf } = fakeShelf({ unmark: async () => DOWN })
    const refused = await showAction(
      post({
        acao: 'desfazer',
        pessoa: 'bruno',
        serie: 'tt1',
        episodio: 'tt11',
      }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(refused.headers.get('Location')).toBe(
      '/meu-gosto?serie=tt1&resultado=recusado#continuar-assistindo',
    )
    const nobody = await showAction(
      post({ serie: 'tt1', ate: 'tt12' }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(nobody.headers.get('Location')).toBe('/')
    log.mockRestore()
  })

  it('sends whoever is not a Dono to the login, and refuses another site', async () => {
    const { shelf, calls } = fakeShelf()
    const fields = { pessoa: 'bruno', serie: 'tt1', ate: 'tt12' }
    const login = await showAction(post(fields), null, shelf, ORIGIN)
    expect(login.headers.get('Location')).toBe('/entrar')
    const foreign = await showAction(
      post(fields, 'https://elsewhere.example'),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(foreign.status).toBe(403)
    expect(calls).toEqual([])
  })
})

describe('her shows over the engine', () => {
  // Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713.
  const VILA = 'tt9050701'

  const useFixtureShelf = () => {
    const engine = makeEngine(useFixture().vars)
    onTestFinished(() => engine.dispose())
    return showShelfFromEngine(engine)
  }

  it('"Vi" marks the next episode today, the list moves on, and the undo takes it back', async () => {
    const shelf = useFixtureShelf()
    const marked = await showAction(
      post({ pessoa: 'iara', serie: VILA, ate: 'tt9050712', agora: 'sim' }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(marked.headers.get('Location')).toBe(
      `/pessoas/iara?serie=${VILA}&resultado=marcado&marcados=tt9050711%2Ctt9050712#continuar-assistindo`,
    )
    const shows = await showsOf('iara', shelf)
    expect(shows?.watching).toEqual([
      expect.objectContaining({
        show: VILA,
        title: 'Vila Serena',
        last: expect.objectContaining({ code: 'T1E2' }),
        next: expect.objectContaining({ code: 'T2E1' }),
      }),
    ])
    expect(shows?.watching[0]?.episodes.map((e) => e.code)).toContain('T3E1')

    const undone = await showAction(
      post({
        acao: 'desfazer',
        pessoa: 'iara',
        serie: VILA,
        episodio: ['tt9050711', 'tt9050712'],
      }),
      BRUNO,
      shelf,
      ORIGIN,
    )
    expect(undone.headers.get('Location')).toContain('resultado=desfeito')
    expect((await showsOf('iara', shelf))?.watching).toEqual([])
  })

  it('is null for a Pessoa the engine does not know', async () => {
    expect(await showsOf('ninguem', useFixtureShelf())).toBeNull()
  })
})
