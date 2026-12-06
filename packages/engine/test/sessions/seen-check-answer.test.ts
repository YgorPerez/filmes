// Quem já viu? answered (#543): a Presente below the Nota minimum marks,
// on the Session's grid, the films she has seen; "Pronto" records them in
// one commit (`recordSeenBatch`) and redoes the Session keeping the
// Mantidos, so the next version has none of them, on screen or not.

import { describe, expect, test } from 'vite-plus/test'
import {
  answerSeenCheck,
  personView,
  recommendSession,
  recordFeedback,
  recordSeenBatch,
  seenCheck,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

// Bruno has 11 Notas: with a minimum of 10 he has his own scale, and Teo,
// with none, is below it.
const own = (fixture: Fixture) =>
  weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

const OWNER = { owner: 'bruno' }

const open = async (fixture: Fixture) =>
  fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
    own(fixture),
    OWNER,
  )

const listed = async (fixture: Fixture, session: string) =>
  (await fixture.ok(seenCheck(session), own(fixture))).people[0]!.films.map(
    (f) => f.id,
  )

describe('answerSeenCheck', () => {
  test('records her marks and the next version has none of them, keeping the rest', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const session = opened.session.id
    const shown = opened.films.map((f) => f.id)
    const top = await listed(fixture, session)
    // Two on the screen and one just below it.
    const offScreen = top.find((id) => !shown.includes(id))!
    const marked = [shown[0]!, shown[2]!, offScreen]

    const answered = await fixture.ok(
      answerSeenCheck({
        session,
        person: 'teo',
        films: marked.map((film, i) =>
          i === 0 ? { film, rating: 9 } : { film },
        ),
      }),
      own(fixture),
      OWNER,
    )

    expect(answered.added).toBe(3)
    const redone = answered.redone!
    expect(redone.session).toMatchObject({ id: session, version: 2 })
    const now = redone.films.map((f) => f.id)
    expect(now).toHaveLength(3)
    for (const film of marked) expect(now).not.toContain(film)
    expect(now[1]).toBe(shown[1])
    const teo = await fixture.ok(personView('teo'))
    expect(JSON.stringify(teo)).toContain(offScreen)
  })

  test('from the link, with no one logged in, she speaks for herself', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id

    const answered = await fixture.ok(
      answerSeenCheck({
        session: opened.session.id,
        person: 'teo',
        films: [{ film }],
      }),
      own(fixture),
    )

    expect(answered.added).toBe(1)
    expect(answered.redone!.films.map((f) => f.id)).not.toContain(film)
  })

  test('a film on the screen she had already seen leaves too', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id
    const answer = {
      session: opened.session.id,
      person: 'teo',
      films: [{ film }],
    }
    await fixture.ok(recordSeenBatch(answer), own(fixture))

    const answered = await fixture.ok(
      answerSeenCheck(answer),
      own(fixture),
      OWNER,
    )

    expect(answered.added).toBe(0)
    expect(answered.redone!.films.map((f) => f.id)).not.toContain(film)
  })

  test('nothing new seen and nothing on the screen redoes nothing', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id
    const answer = {
      session: opened.session.id,
      person: 'teo',
      films: [{ film }],
    }
    await fixture.ok(answerSeenCheck(answer), own(fixture), OWNER)

    const again = await fixture.ok(answerSeenCheck(answer), own(fixture), OWNER)

    expect(again).toEqual({ person: 'teo', added: 0, redone: null })
  })

  test('only for a Presente of the open Session', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id
    const session = opened.session.id

    const stranger = await fixture.run(
      answerSeenCheck({ session, person: 'iara', films: [{ film }] }),
      own(fixture),
      OWNER,
    )
    expect(stranger.exitCode).not.toBe(0)
    expect(stranger.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })

    await fixture.ok(
      recordFeedback({ session, film: null }),
      own(fixture),
      OWNER,
    )
    const closed = await fixture.run(
      answerSeenCheck({ session, person: 'teo', films: [{ film }] }),
      own(fixture),
      OWNER,
    )
    expect(closed.exitCode).not.toBe(0)
  })
})

test('marking every film on the screen redoes the whole list without them', async () => {
  const fixture = useFixture()
  const opened = await open(fixture)
  const shown = opened.films.map((f) => f.id)
  const answered = await fixture.ok(
    answerSeenCheck({
      session: opened.session.id,
      person: 'teo',
      films: shown.map((film) => ({ film })),
    }),
    own(fixture),
  )
  const now = answered.redone!.films.map((f) => f.id)
  expect(now).toHaveLength(3)
  for (const film of shown) expect(now).not.toContain(film)
})
