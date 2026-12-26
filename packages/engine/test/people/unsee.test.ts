// Não vi (#2029, map #2026): on the film page, Vi is a toggle. On a film she has seen, a tap deletes her app Já visto, the
// Nota and the Diário entry of that film in one write; "Desfazer" brings them back as they were (same fato_ids, dates and
// Fonte). What left her file is held in the DataStore until its due time, so either container of the app can undo it;
// past it, `sendDueUnseen` claims the hold and sends the removal to her Trakt, never once she undid it. A Já visto from an import or a Sessão is not hers to delete here: the refusal and the page name it.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  filmPage,
  importTrakt,
  makeEngine,
  personSeen,
  personSeenElsewhereOf,
  restoreUnseen,
  Sqlite,
  unseeFilm,
  sendDueUnseen,
  type Engine,
  type Outcome,
  type TraktConnection,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { tempFolder } from '../temp-folder.ts'

const AUTHOR = { name: 'Teo', email: 'teo@example.org' }
/** Porão Escuro: a film Teo never saw. */
const FILM = 'tt9001801'
/** O Farol de Areia: Teo's Trakt has it, seen and rated 9. */
const TRAKT_FILM = 'tt9000101'

/** A hold that lasts the test; one of 0 is due at once. */
const LONG = 60_000

const facts = (fixture: Fixture, film = FILM) =>
  fixture.ok(
    Effect.gen(function* () {
      return yield* (yield* Sqlite).read((db) =>
        db.all(
          `SELECT fato_id, data, fonte FROM ja_vistos
            WHERE pessoa = 'teo' AND filme_id = ? ORDER BY fato_id`,
          film,
        ),
      )
    }),
  )

/** Teo saw the film on the film page with a Nota and wrote of it, and logged it again in the Diário. */
const withAppWatches = async (fixture: Fixture) => {
  await fixture.ok(
    personSeen({
      person: 'teo',
      film: FILM,
      rating: '8/10',
      source: 'página do filme',
      watched: '2026-11-18',
      text: 'Escuro demais, e bom.',
    }),
  )
  await fixture.ok(
    personSeen({
      person: 'teo',
      film: FILM,
      source: 'página do filme',
      date: '2026-11-19',
    }),
  )
}

const withTraktImport = (fixture: Fixture) =>
  fixture.ok(
    importTrakt({
      person: 'teo',
      original: 'trakt.zip',
      content: zipOf([
        [
          'ratings-movies.json',
          readFileSync(join(ROOT, 'tests/fixture/trakt/ratings-movies.json')),
        ],
        [
          'watched-history-1.json',
          readFileSync(
            join(ROOT, 'tests/fixture/trakt/watched-history-1.json'),
          ),
        ],
      ]),
      author: AUTHOR,
    }),
  )

test('one tap deletes her app Já vistos and Nota of the film, and the page shows it not seen', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)
  expect(await facts(fixture)).toHaveLength(2)

  const done = await fixture.ok(
    unseeFilm({ person: 'teo', film: FILM, undoMs: LONG }),
  )

  expect(done.removed).toBe(2)
  expect(await facts(fixture)).toEqual([])
  const page = await fixture.ok(filmPage({ id: FILM, viewer: 'teo' }))
  expect(page.viewer).toMatchObject({
    seen: null,
    rating: null,
    seenElsewhere: [],
  })
})

test('Desfazer brings back the same Fatos: ids, dates and Fonte', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)
  const before = await facts(fixture)

  await fixture.ok(unseeFilm({ person: 'teo', film: FILM, undoMs: LONG }))
  await fixture.ok(restoreUnseen({ person: 'teo', film: FILM }))

  expect(await facts(fixture)).toEqual(before)
  const page = await fixture.ok(filmPage({ id: FILM, viewer: 'teo' }))
  expect(page.viewer?.rating).toMatchObject({ value: 8 })
})

test('Desfazer past the due time is refused, and the film stays not seen', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)
  await fixture.ok(unseeFilm({ person: 'teo', film: FILM, undoMs: 0 }))

  const out = await fixture.run(restoreUnseen({ person: 'teo', film: FILM }))

  expect(out).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage', reason: 'undo_expired' } },
  })
  expect(await facts(fixture)).toEqual([])
})

test('Desfazer of a film with nothing held is refused', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)
  await fixture.ok(unseeFilm({ person: 'teo', film: FILM, undoMs: LONG }))

  const out = await fixture.run(
    restoreUnseen({ person: 'teo', film: TRAKT_FILM }),
  )

  expect(out).toMatchObject({
    output: { error: { code: 'invalid_usage', reason: 'undo_expired' } },
  })
})

test('the due time comes back with the Não vi, the hold after it', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)

  const done = await fixture.ok(
    unseeFilm({ person: 'teo', film: FILM, undoMs: LONG }),
  )

  const due = Date.parse(done.due)
  expect(due).toBeGreaterThan(Date.now() + LONG - 5_000)
  expect(due).toBeLessThanOrEqual(Date.now() + LONG)
})

test('a film she has no app Já visto of is unknown_seen', async () => {
  const fixture = useFixture()

  const out = await fixture.run(
    unseeFilm({ person: 'teo', film: FILM, undoMs: LONG }),
  )

  expect(out).toMatchObject({ output: { error: { code: 'unknown_seen' } } })
})

test('a Já visto from an import stays, and the refusal and the page name where it came from', async () => {
  const fixture = useFixture()
  await withTraktImport(fixture)
  await fixture.ok(
    personSeen({
      person: 'teo',
      film: TRAKT_FILM,
      rating: '7/10',
      source: 'página do filme',
    }),
  )
  const before = await facts(fixture, TRAKT_FILM)

  const out = await fixture.run(
    unseeFilm({ person: 'teo', film: TRAKT_FILM, undoMs: LONG }),
  )

  expect(out).toMatchObject({
    exitCode: 2,
    output: {
      error: {
        code: 'invalid_usage',
        reason: 'seen_elsewhere',
        message: expect.stringContaining('Trakt de Teo'),
      },
    },
  })
  expect(await facts(fixture, TRAKT_FILM)).toEqual(before)
  const page = await fixture.ok(filmPage({ id: TRAKT_FILM, viewer: 'teo' }))
  expect(page.viewer?.seenElsewhere).toEqual(['Trakt de Teo'])
  // The cards say the same, and leave out a film with nothing from elsewhere.
  expect(
    await fixture.ok(
      personSeenElsewhereOf({ person: 'teo', films: [TRAKT_FILM, FILM] }),
    ),
  ).toEqual({ [TRAKT_FILM]: ['Trakt de Teo'] })
})

type Post = { path: string; body: unknown; response: unknown }

/** Recordings of Trakt's answers to exactly these POSTs. */
const recordings = (posts: readonly Post[]) => {
  const dir = tempFolder('unsee')
  mkdirSync(join(dir, 'trakt'))
  for (const { path, body, response } of posts) {
    const hash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('hex')
      .slice(0, 12)
    const kind = path.slice('/sync/'.length).replace('/', '-')
    writeFileSync(
      join(dir, 'trakt', `post-${kind}-${hash}.json`),
      JSON.stringify({ request: { path, body }, response }),
    )
  }
  return dir
}

const engineFor = (fixture: Fixture, dir: string): Engine => {
  const connection: TraktConnection = {
    clientId: 'fixture',
    accessToken: async () => 'fixture-token',
    connected: async (person) => person === 'teo',
  }
  return makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: dir },
    { trakt: connection },
  )
}

const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
  const done = await running
  if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
  return done.output
}

const NONE_MISSING = { not_found: { movies: [] } }
const REMOVALS: Post[] = [
  {
    path: '/sync/history/remove',
    body: { movies: [{ ids: { imdb: FILM } }] },
    response: { deleted: { movies: 1 }, ...NONE_MISSING },
  },
  {
    path: '/sync/ratings/remove',
    body: { movies: [{ ids: { imdb: FILM } }] },
    response: { deleted: { movies: 1 }, ...NONE_MISSING },
  },
]

const run = async <A>(engine: Engine, task: (e: Engine) => Promise<A>) => {
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

test('Não vi on Trakt: once due, the removal goes to her Trakt history and ratings', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)

  const sent = await run(
    engineFor(fixture, recordings(REMOVALS)),
    async (e) => {
      await ok(e.run(unseeFilm({ person: 'teo', film: FILM, undoMs: 0 })))
      return ok(e.run(sendDueUnseen))
    },
  )

  expect(sent).toEqual({
    sent: [{ person: 'teo', film: FILM, sent: true }],
    next: null,
  })
})

test('Não vi on Trakt: nothing goes before the due time, which `next` says', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)

  const { done, sent } = await run(
    engineFor(fixture, recordings([])),
    async (e) => {
      const done = await ok(
        e.run(unseeFilm({ person: 'teo', film: FILM, undoMs: LONG })),
      )
      return { done, sent: await ok(e.run(sendDueUnseen)) }
    },
  )

  expect(sent).toEqual({ sent: [], next: done.due })
})

test('Não vi on Trakt: nothing reaches Trakt once she undid it', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)

  // No recording: any post would come back as a failure warning.
  const sent = await run(engineFor(fixture, recordings([])), async (e) => {
    await ok(e.run(unseeFilm({ person: 'teo', film: FILM, undoMs: LONG })))
    await ok(e.run(restoreUnseen({ person: 'teo', film: FILM })))
    return ok(e.run(sendDueUnseen))
  })

  expect(sent).toEqual({ sent: [], next: null })
})

test('blue-green: the other container undoes it, and then neither sends', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)
  const blue = engineFor(fixture, recordings([]))
  const green = engineFor(fixture, recordings([]))
  try {
    await ok(blue.run(unseeFilm({ person: 'teo', film: FILM, undoMs: LONG })))
    await ok(green.run(restoreUnseen({ person: 'teo', film: FILM })))

    expect(await ok(blue.run(sendDueUnseen))).toEqual({ sent: [], next: null })
    expect(await ok(green.run(sendDueUnseen))).toEqual({
      sent: [],
      next: null,
    })
    expect(await facts(fixture)).toHaveLength(2)
  } finally {
    await blue.dispose()
    await green.dispose()
  }
})

test('blue-green: a due removal goes once, from whichever container claims it', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)
  const blue = engineFor(fixture, recordings(REMOVALS))
  const green = engineFor(fixture, recordings(REMOVALS))
  try {
    await ok(blue.run(unseeFilm({ person: 'teo', film: FILM, undoMs: 0 })))

    const first = await ok(green.run(sendDueUnseen))
    const second = await ok(blue.run(sendDueUnseen))

    expect(first.sent).toEqual([{ person: 'teo', film: FILM, sent: true }])
    expect(second.sent).toEqual([])
  } finally {
    await blue.dispose()
    await green.dispose()
  }
})

test('Não vi on Trakt: a Trakt failure is a warning, and the film stays not seen', async () => {
  const fixture = useFixture()
  await withAppWatches(fixture)

  const out = await run(engineFor(fixture, recordings([])), async (e) => {
    await ok(e.run(unseeFilm({ person: 'teo', film: FILM, undoMs: 0 })))
    return ok(e.run(sendDueUnseen))
  })

  expect(out.sent).toEqual([
    {
      person: 'teo',
      film: FILM,
      sent: false,
      warnings: [expect.stringContaining('Trakt')],
    },
  ])
  expect(await facts(fixture)).toEqual([])
})
