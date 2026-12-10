// A guest on the Link da Sessão becomes a Pessoa (#399): "Não estou na
// lista" creates her, marks her the Session's guest and redoes the Session
// with her among the Presentes. A guest may then import her own Letterboxd
// from the link, signed by the Session's Dono, and the Session is redone
// with her taste.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  type EngineServices,
  type Run,
  editSessionAttendees,
  guestImportAuthor,
  importLetterboxd,
  joinSession,
  pairwiseQuestions,
  personView,
  readSession,
  recommendSession,
  recordFeedback,
  redoForGuest,
  sessionGuests,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'

const OWNER = { owner: 'bruno' }

const open = async (fixture: Fixture) =>
  fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
    undefined,
    OWNER,
  )

const front = async (fixture: Fixture, session: string) =>
  (await fixture.ok(readSession(session))).frontmatter

const errorOf = async <A, E>(
  fixture: Fixture,
  effect: Effect.Effect<A, E, EngineServices | Run>,
) => (await fixture.run(effect)).output

describe('joinSession', () => {
  test('creates the Pessoa, marks her a guest and redoes the Session with her', async () => {
    const fixture = useFixture()
    const first = await open(fixture)
    const session = first.session.id

    // No one is logged in on the link.
    const joined = await fixture.ok(joinSession({ session, name: ' Marina ' }))

    expect(joined.person).toBe('marina')
    expect(joined.redone).toMatchObject({
      session: { id: session, version: 2 },
      attendees: ['bruno', 'iara', 'marina'],
      kept: first.films.map((f) => f.id),
    })
    expect(await fixture.ok(personView('marina'))).toMatchObject({
      name: 'Marina',
      owner: false,
    })
    const written = await front(fixture, session)
    expect(sessionGuests(written)).toEqual(['marina'])
    // The Session's Dono stays its Dono; she has no Notas, so she is asked.
    expect(written.get('owner')).toBe('bruno')
    const asked = await fixture.ok(
      pairwiseQuestions({ session, person: 'marina' }),
    )
    expect(asked.pairs.length).toBeGreaterThan(0)
  })

  test('a second tap with her name joins nothing new', async () => {
    const fixture = useFixture()
    const session = (await open(fixture)).session.id
    await fixture.ok(joinSession({ session, name: 'Marina' }))

    const again = await fixture.ok(joinSession({ session, name: 'marina' }))

    expect(again).toEqual({ person: 'marina', redone: null })
    expect(sessionGuests(await front(fixture, session))).toEqual(['marina'])
  })

  test('a guest the Dono took out comes back with her name', async () => {
    const fixture = useFixture()
    const session = (await open(fixture)).session.id
    await fixture.ok(joinSession({ session, name: 'Marina' }))
    await fixture.ok(
      editSessionAttendees(session, ['bruno', 'iara']),
      undefined,
      OWNER,
    )

    const back = await fixture.ok(joinSession({ session, name: 'Marina' }))

    expect(back.redone?.attendees).toEqual(['bruno', 'iara', 'marina'])
  })

  test('refuses a name that finds another Pessoa, an empty one and a closed Session', async () => {
    const fixture = useFixture()
    const first = await open(fixture)
    const session = first.session.id

    expect(
      await errorOf(fixture, joinSession({ session, name: 'Teo' })),
    ).toMatchObject({ error: { code: 'person_exists' } })
    expect(
      await errorOf(fixture, joinSession({ session, name: '   ' })),
    ).toMatchObject({
      error: { code: 'invalid_usage', reason: 'name_required' },
    })
    expect(
      await errorOf(fixture, joinSession({ session, name: 'x'.repeat(41) })),
    ).toMatchObject({
      error: { code: 'invalid_usage', reason: 'name_too_long' },
    })

    await fixture.ok(
      recordFeedback({ session, film: first.films[0]!.id }),
      undefined,
      OWNER,
    )
    expect(
      await errorOf(fixture, joinSession({ session, name: 'Marina' })),
    ).toMatchObject({ error: { code: 'closed_session' } })
  })
})

const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

const olgaZip = () =>
  zipOf(
    readdirSync(OLGA)
      .filter((name) => name.endsWith('.csv'))
      .sort()
      .map((name) => [name, readFileSync(join(OLGA, name))] as const),
  )

describe('a guest imports from the link', () => {
  test('only a guest of the open Session imports, signed by its Dono, and the Session is redone', async () => {
    const fixture = useFixture()
    const session = (await open(fixture)).session.id
    await fixture.ok(joinSession({ session, name: 'Olga' }))

    expect(
      await errorOf(fixture, guestImportAuthor({ session, person: 'iara' })),
    ).toMatchObject({ error: { code: 'invalid_usage', reason: 'not_guest' } })
    const author = await fixture.ok(
      guestImportAuthor({ session, person: 'olga' }),
    )
    expect(author.name).toBe('Bruno')

    const imported = await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga-2026-11-20-utc.zip',
        content: olgaZip(),
        author,
      }),
    )
    expect(imported.changes.newRatings).toBeGreaterThan(0)
    const redone = await fixture.ok(redoForGuest({ session, person: 'olga' }))
    expect(redone).toMatchObject({
      session: { id: session, version: 3 },
      attendees: ['bruno', 'iara', 'olga'],
    })

    await fixture.ok(
      editSessionAttendees(session, ['bruno', 'iara']),
      undefined,
      OWNER,
    )
    expect(
      await errorOf(fixture, guestImportAuthor({ session, person: 'olga' })),
    ).toMatchObject({ error: { reason: 'not_guest' } })
  })

  test('after the night is counted she still imports, and nothing is redone (#1356)', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const session = opened.session.id
    await fixture.ok(joinSession({ session, name: 'Olga' }))
    await fixture.ok(
      recordFeedback({ session, film: opened.films[0]!.id }),
      undefined,
      OWNER,
    )

    const author = await fixture.ok(
      guestImportAuthor({ session, person: 'olga' }),
    )
    expect(author.name).toBe('Bruno')
    expect(
      await errorOf(fixture, guestImportAuthor({ session, person: 'iara' })),
    ).toMatchObject({ error: { reason: 'not_guest' } })
    expect(
      await fixture.ok(redoForGuest({ session, person: 'olga' })),
    ).toBeNull()
  })
})
