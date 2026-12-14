import { toggleWatchlistInput } from '#/content/catalog-inputs'
import { command } from '../../test/domain-command'
// The Galeria's "Quero ver" (#566) on the real engine fixture: the toggle
// in a poster's menu puts the film on the logged-in Dono's Lista do filmes
// and takes it off, and a film only an import brought stays where it is.
import {
  importLetterboxd,
  makeEngine,
  personWatchlistOf,
  type Engine,
} from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { zipOf } from '../../../packages/engine/test/imports/zip.ts'
import type { Viewer } from './gallery-rating'
import { toggleWatchlistAction } from './gallery-watchlist'

const BRUNO: Viewer = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
}

const ORIGIN = 'http://localhost'

/** The toggle's POST, as the page's script sends it. */
const post = (
  fields: ReadonlyArray<[string, string]>,
  { origin = ORIGIN } = {},
) => {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  return command(toggleWatchlistInput, {
    fields: body,
    headers: { origin },
  })
}

async function withEngine<A>(
  vars: Record<string, string | undefined>,
  task: (engine: Engine) => Promise<A>,
) {
  const engine = makeEngine(vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const listOf = async (engine: Engine, film: string) => {
  const outcome = await engine.run(
    personWatchlistOf({ person: 'bruno', films: [film] }),
  )
  if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
  return outcome.output[film] ?? null
}

// Jardim Suspenso (tt9000301) is on no list of Bruno's.
const FILM = 'tt9000301'

const toggle = (engine: Engine, film: string, on: 'sim' | 'nao') =>
  toggleWatchlistAction(
    post([
      ['filme', film],
      ['lista', on],
    ]),
    BRUNO,
    engine,
    ORIGIN,
  ).then((answer) => answer.value)

describe('toggleWatchlistAction', () => {
  it('puts the film on her Lista do filmes and takes it off', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      expect(await toggle(engine, FILM, 'sim')).toEqual({ watchlist: 'filmes' })
      expect(await listOf(engine, FILM)).toBe('filmes')

      expect(await toggle(engine, FILM, 'nao')).toEqual({ watchlist: null })
      expect(await listOf(engine, FILM)).toBeNull()
    })
  })

  it('refuses to take off a film only an import brought, naming the service', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importLetterboxd({
        person: 'bruno',
        original: 'letterboxd-bruno.zip',
        author: { name: 'Bruno', email: 'bruno@example.org' },
        content: zipOf([
          [
            'watchlist.csv',
            'Date,Name,Year,Letterboxd URI\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n',
          ],
        ]),
      }),
    )
    await withEngine(fixture.vars, async (engine) => {
      expect(await toggle(engine, FILM, 'nao')).toEqual({
        error: 'importado',
      })
      expect(await listOf(engine, FILM)).toBe('Letterboxd')
    })
  })

  it('refuses a broken form, a film out of the Catálogo, another site and no login', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      expect(await toggle(engine, FILM, 'talvez' as 'sim')).toEqual({
        error: 'pedido',
      })
      expect(await toggle(engine, 'tt9999999', 'sim')).toEqual({
        error: 'alvo',
      })
      const fields: Array<[string, string]> = [
        ['filme', FILM],
        ['lista', 'sim'],
      ]
      const foreign = await toggleWatchlistAction(
        post(fields, { origin: 'https://example.org' }),
        BRUNO,
        engine,
        ORIGIN,
      )
      expect(foreign).toMatchObject({ status: 403 })
      const nobody = await toggleWatchlistAction(
        post(fields),
        null,
        engine,
        ORIGIN,
      )
      expect(nobody).toMatchObject({ to: '/entrar' })
      expect(await listOf(engine, FILM)).toBeNull()
    })
  })
})
