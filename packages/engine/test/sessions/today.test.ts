// Today's open Session (#548): a new Session offers to continue the one the
// Dono already has open today instead.

import { describe, expect, test } from 'vite-plus/test'
import {
  openSessionOfToday,
  recommendSession,
  recordFeedback,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

/** "dono" is Bruno in the fixture. */
const AS_BRUNO = { owner: 'bruno' }

describe('openSessionOfToday', () => {
  test('gives the latest open Session of today the Dono is in', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_BRUNO,
    )
    const later = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
      undefined,
      AS_BRUNO,
    )

    const today = await fixture.ok(openSessionOfToday, undefined, AS_BRUNO)

    expect(today).toEqual({
      id: later.session.id,
      attendees: ['bruno', 'teo'],
      openedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
    })
  })

  test('is null for a Dono who is not among the Presentes', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_BRUNO,
    )

    expect(
      await fixture.ok(openSessionOfToday, undefined, { owner: 'vera' }),
    ).toBeNull()
  })

  test('is null once the Session was told', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_BRUNO,
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: opened.films[0]!.id,
        ratings: ['bruno=4', 'iara=4'],
      }),
      undefined,
      AS_BRUNO,
    )

    expect(await fixture.ok(openSessionOfToday, undefined, AS_BRUNO)).toBeNull()
  })
})
