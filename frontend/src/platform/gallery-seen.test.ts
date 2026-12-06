// The Galeria's one-tap Já vi (#562) on the real engine fixture: a Nota,
// "Vi, sem nota" or "Já vi, mas reveria" written to the logged-in Dono's
// own file, the stamp it gives back, and "Desfazer".
import { makeEngine, personSeenOf, type Engine } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { markSeenAction } from './gallery-seen'
import type { Viewer } from './gallery-rating'

const BRUNO: Viewer = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
}

const ORIGIN = 'http://localhost'

/** The strip's POST, as the page's script sends it. */
const post = (
  fields: ReadonlyArray<[string, string]>,
  { origin = ORIGIN } = {},
) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return new Request(`${ORIGIN}/galeria/ja-vi`, {
    method: 'POST',
    body,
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

const seenOf = async (engine: Engine, film: string) => {
  const outcome = await engine.run(
    personSeenOf({ person: 'bruno', films: [film] }),
  )
  if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
  return outcome.output[film] ?? null
}

// Bruno has not seen Pequenos Milagres (tt9000601).
const FILM = 'tt9000601'

describe('markSeenAction', () => {
  it('writes a Nota to the Dono, stamps the poster, and Desfazer takes it back', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const answer = await markSeenAction(
        post([
          ['filme', FILM],
          ['nota', '8'],
        ]),
        BRUNO,
        engine,
        ORIGIN,
      )
      expect(answer.status).toBe(200)
      const body = (await answer.json()) as { mark: unknown; undo: string[] }
      expect(body.mark).toBe(8)
      expect(body.undo).toHaveLength(1)
      expect(await seenOf(engine, FILM)).toBe(8)

      const undone = await markSeenAction(
        post(body.undo.map((token) => ['desfazer', token])),
        BRUNO,
        engine,
        ORIGIN,
      )
      expect(await undone.json()).toEqual({ mark: null, undo: [] })
      expect(await seenOf(engine, FILM)).toBeNull()
    })
  })

  it('writes "Já vi, mas reveria" as a Já visto with no Nota and the Reveria, both undone together', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const answer = await markSeenAction(
        post([
          ['filme', FILM],
          ['nota', 'reveria'],
        ]),
        BRUNO,
        engine,
        ORIGIN,
      )
      const body = (await answer.json()) as { mark: unknown; undo: string[] }
      // The stamp says JÁ VI, as it will once the page loads again.
      expect(body.mark).toBe('seen')
      expect(body.undo).toHaveLength(2)
      expect(await seenOf(engine, FILM)).toBe('seen')

      await markSeenAction(
        post(body.undo.map((token) => ['desfazer', token])),
        BRUNO,
        engine,
        ORIGIN,
      )
      expect(await seenOf(engine, FILM)).toBeNull()
    })
  })

  it('refuses a Nota off the scale, a film out of the Catálogo, another site and no login, writing nothing', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const send = (fields: ReadonlyArray<[string, string]>) =>
        markSeenAction(post(fields), BRUNO, engine, ORIGIN)
      expect(
        await (
          await send([
            ['filme', FILM],
            ['nota', '11'],
          ])
        ).json(),
      ).toEqual({ error: 'pedido' })
      expect(
        await (
          await send([
            ['filme', 'tt9999999'],
            ['nota', '8'],
          ])
        ).json(),
      ).toEqual({ error: 'alvo' })
      // A form of another site, and no login.
      const foreign = await markSeenAction(
        post(
          [
            ['filme', FILM],
            ['nota', '8'],
          ],
          { origin: 'https://example.org' },
        ),
        BRUNO,
        engine,
        ORIGIN,
      )
      expect(foreign.status).toBe(403)
      const nobody = await markSeenAction(
        post([
          ['filme', FILM],
          ['nota', '8'],
        ]),
        null,
        engine,
        ORIGIN,
      )
      expect(nobody.headers.get('location')).toBe('/entrar')
      expect(await seenOf(engine, FILM)).toBeNull()
    })
  })
})
