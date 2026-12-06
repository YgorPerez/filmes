// Opening a Session is idempotent (#547): an open that repeats one from a
// moment ago, or finds an open Session of today with no version yet,
// returns that Session instead of creating another.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import { recommendSession } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const sessionsIn = (fixture: Fixture) =>
  readdirSync(join(fixture.data, 'sessions')).filter((f) => f.endsWith('.md'))

const sessionFile = (fixture: Fixture, id: string) =>
  join(fixture.data, 'sessions', `${id}.md`)

/** Rewrites a frontmatter line of Session `id`. */
const editLine = (
  fixture: Fixture,
  id: string,
  pattern: RegExp,
  line: string,
) => {
  const file = sessionFile(fixture, id)
  writeFileSync(file, readFileSync(file, 'utf8').replace(pattern, line))
}

describe('opening a Session is idempotent', () => {
  test('the same request again a moment later returns the same Session', async () => {
    const fixture = useFixture()
    const request = { attendees: ['dono', 'iara'], request: 'algo leve' }

    const first = await fixture.ok(recommendSession(request))
    const second = await fixture.ok(recommendSession(request))

    expect(second.session).toEqual(first.session)
    expect(second.reused).toBe(true)
    expect(first.reused).toBeUndefined()
    expect(second.films.map((f) => f.id)).toEqual(first.films.map((f) => f.id))
    expect(sessionsIn(fixture)).toEqual(['2026-11-20-iara.md'])
  })

  test('other Presentes open another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    const other = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], request: 'algo leve' }),
    )

    expect(other.reused).toBeUndefined()
    expect(sessionsIn(fixture).toSorted()).toEqual([
      '2026-11-20-iara.md',
      '2026-11-20-teo.md',
    ])
  })

  test('another request opens another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    const other = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'terror' }),
    )

    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('another Regra opens another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    const other = await fixture.ok(
      recommendSession({
        attendees: ['dono', 'iara'],
        request: 'algo leve',
        rule: 'average',
      }),
    )

    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('a request with no text opens another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(recommendSession({ attendees: ['dono', 'iara'] }))
    const other = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )

    expect(other.reused).toBeUndefined()
    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('the same request after ten minutes opens another Session', async () => {
    const fixture = useFixture()
    const request = { attendees: ['dono', 'iara'], request: 'algo leve' }
    await fixture.ok(recommendSession(request))
    editLine(
      fixture,
      '2026-11-20-iara',
      /^opened_at: .*$/mu,
      `opened_at: '${new Date(Date.now() - 11 * 60_000).toISOString()}'`,
    )

    const other = await fixture.ok(recommendSession(request))

    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('an open Session of today with no version is redone with the new request', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    editLine(fixture, '2026-11-20-iara', /^recommendation:[^]*?(?=^\w)/mu, '')
    editLine(
      fixture,
      '2026-11-20-iara',
      /^opened_at: .*$/mu,
      `opened_at: '${new Date(Date.now() - 60 * 60_000).toISOString()}'`,
    )

    const redone = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'terror' }),
    )

    expect(redone.reused).toBe(true)
    expect(redone.session).toEqual({
      id: '2026-11-20-iara',
      file: 'sessions/2026-11-20-iara.md',
      version: 1,
    })
    expect(redone.films.length).toBeGreaterThan(0)
    const text = readFileSync(sessionFile(fixture, '2026-11-20-iara'), 'utf8')
    expect(text).toContain('request: terror')
    expect(text).toContain(redone.films[0]!.id)
    expect(sessionsIn(fixture)).toEqual(['2026-11-20-iara.md'])
  })
})
