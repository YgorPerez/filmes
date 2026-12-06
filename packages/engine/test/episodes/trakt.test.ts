// Envio ao Trakt of episodes (#533): the episodes a Pessoa marks go to the
// history of her Trakt, and her episode ratings to its ratings, when she
// connected it. Only what the marking added goes; unmarking takes nothing
// back. The recordings match each POST's exact body: no request reaches the
// network.

import { join } from 'node:path'
import { expect, test, vi } from 'vite-plus/test'
import {
  makeEngine,
  markEpisodes,
  TRAKT_REVOKED,
  unmarkEpisode,
  type TraktConnection,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'

type Token = Awaited<ReturnType<TraktConnection['accessToken']>>

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715.
const VILA = 'tt9050701'

const setup = (
  fixture: Fixture,
  token: (person: string) => Token = (person) =>
    person === 'iara' ? 'fixture-token' : null,
) => {
  const accessToken = vi.fn<TraktConnection['accessToken']>(async (person) =>
    token(person),
  )
  const engine = makeEngine(
    {
      ...fixture.vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    },
    { trakt: { clientId: 'fixture', accessToken } },
  )
  return { engine, accessToken }
}

test('marking sends the new episodes in one history call, then only the next ones', async () => {
  const { engine, accessToken } = setup(useFixture())
  try {
    const first = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        upTo: 'tt9050712',
        date: '2026-11-20',
      }),
    )
    expect(first.exitCode).toBe(0)
    expect(first.output).not.toHaveProperty('warnings')
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual(['iara'])
    accessToken.mockClear()

    // T1E1 and T1E2 are already in her history: only T2E1 goes.
    const second = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        upTo: 'tt9050713',
        date: '2026-11-21',
      }),
    )
    expect(second.exitCode).toBe(0)
    expect(second.output).not.toHaveProperty('warnings')
    expect(accessToken).toHaveBeenCalledTimes(1)
  } finally {
    await engine.dispose()
  }
})

test('an undated episode goes without a day, and its rating goes on its own', async () => {
  const { engine, accessToken } = setup(useFixture())
  try {
    const out = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050714'],
        rating: 7,
      }),
    )
    expect(out.exitCode).toBe(0)
    expect(out.output).not.toHaveProperty('warnings')
    // The history, then the rating.
    expect(accessToken).toHaveBeenCalledTimes(2)
    accessToken.mockClear()

    // A new rating of an episode already sent goes alone.
    const rerated = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050714'],
        rating: 9,
      }),
    )
    expect(rerated.output).not.toHaveProperty('warnings')
    expect(accessToken).toHaveBeenCalledTimes(1)
    accessToken.mockClear()

    // The same rating again, and the unmark, send nothing.
    await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050714'],
        rating: 9,
      }),
    )
    await engine.run(unmarkEpisode({ person: 'iara', episode: 'tt9050714' }))
    expect(accessToken).not.toHaveBeenCalled()
  } finally {
    await engine.dispose()
  }
})

test('an episode Trakt does not know becomes a warning', async () => {
  const { engine } = setup(useFixture())
  try {
    const out = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050715'],
        date: '2026-11-20',
      }),
    )
    expect(out).toMatchObject({
      exitCode: 0,
      output: {
        marked: [expect.objectContaining({ episode: 'tt9050715' })],
        warnings: [
          'O Trakt não encontrou Vila Serena T3E1 Despedida; ele ficou fora do envio.',
        ],
      },
    })
  } finally {
    await engine.dispose()
  }
})

test('a refused grant asks her to reconnect, and the marking stays', async () => {
  const { engine } = setup(useFixture(), () => TRAKT_REVOKED)
  try {
    const out = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        upTo: 'tt9050712',
        date: '2026-11-20',
      }),
    )
    expect(out).toMatchObject({
      exitCode: 0,
      output: {
        marked: [expect.anything(), expect.anything()],
        warnings: [
          'O Trakt de Iara recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.',
        ],
      },
    })
  } finally {
    await engine.dispose()
  }
})

test('without consent nothing is sent', async () => {
  const { engine, accessToken } = setup(useFixture(), () => null)
  try {
    const out = await engine.run(
      markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050712' }),
    )
    expect(out.output).not.toHaveProperty('warnings')
    expect(accessToken).toHaveBeenCalledTimes(1)
  } finally {
    await engine.dispose()
  }
})
