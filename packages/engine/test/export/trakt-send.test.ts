// "Enviar tudo ao Trakt" (#1301): her Já vistos and Notas go to the Trakt
// she connected, but only what her account lacks: it is read first (the
// recordings of `me`, which has O Farol de Areia seen and rated 9). The
// recordings match each POST's exact body: no request reaches the network.
//
// Teo has nothing in the fixture: the tests write the rows his imports
// would.

import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { expect, test, vi } from 'vite-plus/test'
import {
  makeEngine,
  sendAllToTrakt,
  TRAKT_REVOKED,
  type TraktConnection,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'

type Token = Awaited<ReturnType<TraktConnection['accessToken']>>

const FAROL = 'tt9000101'
const PEQUENOS_MILAGRES = 'tt9000601'
const CASA_CHEIA = 'tt9000602'
const OUTSIDE = 'tt1112223'

const setup = (fixture: Fixture, token: Token = 'fixture-token') => {
  const accessToken = vi.fn<TraktConnection['accessToken']>(async () => token)
  const engine = makeEngine(
    {
      ...fixture.vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    },
    { trakt: { clientId: 'fixture', accessToken } },
  )
  return { engine, accessToken }
}

/** Teo's rows: O Farol as her Trakt has it, a Nota and an Assistida Trakt
 * lacks, and a film outside the Catálogo, which Trakt does not know. */
function teoRows(fixture: Fixture, farol: number) {
  const db = new DatabaseSync(fixture.database)
  try {
    const nota = db.prepare(
      "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte) VALUES (?, 'teo', ?, ?, ?, 'Letterboxd do Teo')",
    )
    nota.run('n:farol', FAROL, farol, '2025-02-05')
    nota.run('n:milagres', PEQUENOS_MILAGRES, 4, '2026-11-15')
    nota.run('n:fora', OUTSIDE, 3.5, '2024-01-09')
    db.prepare(
      "INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte, assistida) VALUES ('j:casa', 'teo', ?, 'declarado', '2026-11-12', 'Letterboxd do Teo', '2026-11-10')",
    ).run(CASA_CHEIA)
  } finally {
    db.close()
  }
}

test('sends what her Trakt lacks, in one history and one ratings call', async () => {
  const fixture = useFixture()
  teoRows(fixture, 4.5)
  const { engine, accessToken } = setup(fixture)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.exitCode).toBe(0)
    // O Farol is in her history with her 9: neither goes. The film outside
    // the Catálogo goes to the history, Trakt does not know it, and its
    // Nota stays home.
    expect(out.output).toEqual({
      person: 'teo',
      history: 2,
      ratings: 1,
      unknown: 1,
      warnings: [`O Trakt não encontrou ${OUTSIDE}; ele ficou fora do envio.`],
    })
    // The read, the history and the ratings.
    expect(accessToken).toHaveBeenCalledTimes(3)
  } finally {
    await engine.dispose()
  }
})

test('what her Trakt already has sends nothing', async () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  try {
    db.prepare(
      "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte) VALUES ('n:farol', 'teo', ?, 4.5, '2025-02-05', 'Trakt do Teo')",
    ).run(FAROL)
  } finally {
    db.close()
  }
  const { engine, accessToken } = setup(fixture)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.output).toEqual({
      person: 'teo',
      history: 0,
      ratings: 0,
      unknown: 0,
    })
    // Only the read: no POST.
    expect(accessToken).toHaveBeenCalledTimes(1)
  } finally {
    await engine.dispose()
  }
})

test('without her connection, nothing goes', async () => {
  const fixture = useFixture()
  const { engine } = setup(fixture, null)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.exitCode).not.toBe(0)
    expect(out.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'trakt_not_linked' },
    })
  } finally {
    await engine.dispose()
  }
})

test('a refused grant asks her to reconnect', async () => {
  const fixture = useFixture()
  const { engine } = setup(fixture, TRAKT_REVOKED)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.output).toEqual({
      person: 'teo',
      history: 0,
      ratings: 0,
      unknown: 0,
      revoked: true,
      warnings: [
        'O Trakt de Teo recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.',
      ],
    })
  } finally {
    await engine.dispose()
  }
})

test('a server without Trakt refuses', async () => {
  const fixture = useFixture()
  const out = await fixture.run(sendAllToTrakt({ person: 'teo' }))
  expect(out.output).toMatchObject({
    error: { code: 'source_unavailable', reason: 'trakt_off' },
  })
})
