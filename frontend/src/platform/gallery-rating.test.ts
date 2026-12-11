// The Galeria's rating mode (#569) on the real engine fixture: whose taste
// the logged-in Dono rates, the films that Pessoa has not seen, and Pronto,
// which writes her Notas and her "Vi, sem nota" in one commit.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeEngine, type Engine } from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import type { RatingModeSearch } from '#/content/gallery-rating'
import { rateModeAction, ratingModePage, type Viewer } from './gallery-rating'

const BRUNO: Viewer = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
}

const ORIGIN = 'http://localhost'

/** Pronto's POST: the page's query in the address, the draft in the form. */
const post = (
  query: string,
  fields: Record<string, string>,
  origin = ORIGIN,
) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return new Request(`${ORIGIN}/galeria/avaliar/enviar?${query}`, {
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

/** The films of every page of the rating mode, each from the cursor the
 * page before gave (#894). */
async function unseenIds(engine: Engine, search: RatingModeSearch) {
  const ids: string[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await ratingModePage(engine, BRUNO, search, cursor)
    if (page.kind !== 'page' || page.gallery === null) throw new Error('none')
    ids.push(...page.gallery.films.map((f) => f.id))
    if (page.gallery.next === null) return ids
    cursor = page.gallery.next
  }
}

describe('ratingModePage', () => {
  it('rates for a Pessoa with no account: her name, her Notas of 20, and the films she has not seen', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const page = await ratingModePage(engine, BRUNO, { pessoa: 'teo' })

      expect(page).toMatchObject({
        kind: 'page',
        person: 'teo',
        name: 'Teo',
        rated: 0,
        needed: 20,
        imported: false,
      })
      // Bruno gave a Nota to O Farol de Areia; Teo has seen nothing.
      const ids = await unseenIds(engine, { pessoa: 'teo' })
      expect(ids).toContain('tt9000101')
      expect(page?.kind === 'page' && page.gallery!.total).toBe(120)
    })
  })

  it('rates for herself with no `pessoa`, and leaves out what she has seen', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const page = await ratingModePage(engine, BRUNO, {})

      expect(page).toMatchObject({ kind: 'page', person: 'bruno' })
      const ids = await unseenIds(engine, {})
      expect(ids).not.toContain('tt9000101')
    })
  })

  it('refuses another Dono and a name of no one', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      expect(await ratingModePage(engine, BRUNO, { pessoa: 'vera' })).toEqual({
        kind: 'refused',
        reason: 'dono',
      })
      expect(
        await ratingModePage(engine, BRUNO, { pessoa: 'ninguem' }),
      ).toEqual({ kind: 'refused', reason: 'pessoa' })
    })
  })
})

describe('Pronto in the rating mode', () => {
  it('writes the Notas and the films seen without one in one commit, signed by the Dono', async () => {
    const fixture = useFixture()
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: fixture.data, encoding: 'utf8' })
    git('init', '--quiet', '-b', 'master')
    git('add', '--all')
    git(
      '-c',
      'user.name=Setup',
      '-c',
      'user.email=s@example.org',
      'commit',
      '--quiet',
      '-m',
      'initial',
    )

    const response = await withEngine(fixture.vars, (engine) =>
      rateModeAction(
        post('genero=Drama&pessoa=teo', {
          'nota.tt9000601': '8',
          'nota.tt9000701': '3',
          'visto.tt9000702': 'sim',
        }),
        BRUNO,
        engine,
        ORIGIN,
      ),
    )

    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe(
      '/galeria/avaliar?genero=Drama&pessoa=teo&feito=2&vistos=1',
    )
    expect(git('log', '--format=%an|%s').trim().split('\n')).toEqual([
      'Bruno|pessoa notas teo: 3',
      'Setup|initial',
    ])
    const file = readFileSync(join(fixture.data, 'people', 'teo.md'), 'utf8')
    expect(file).toContain('A Última Estação')
  })
})

describe('Pronto in the rating mode, refused', () => {
  it('refuses another Dono, an empty Pronto, and anyone not logged in', async () => {
    const fixture = useFixture()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const [dono, empty, nobody] = await withEngine(fixture.vars, (engine) =>
        Promise.all([
          rateModeAction(
            post('pessoa=vera', { 'nota.tt9000601': '8' }),
            BRUNO,
            engine,
            ORIGIN,
          ),
          rateModeAction(post('pessoa=teo', {}), BRUNO, engine, ORIGIN),
          rateModeAction(post('pessoa=teo', {}), null, engine, ORIGIN),
        ]),
      )

      expect(dono.headers.get('Location')).toBe(
        '/galeria/avaliar?pessoa=vera&erro=dono',
      )
      expect(empty.headers.get('Location')).toBe(
        '/galeria/avaliar?pessoa=teo&erro=pedido',
      )
      expect(nobody.headers.get('Location')).toBe('/entrar')
      expect(
        readFileSync(join(fixture.data, 'people', 'vera.md'), 'utf8'),
      ).not.toContain('Pequenos Milagres')
    } finally {
      log.mockRestore()
    }
  })
})
