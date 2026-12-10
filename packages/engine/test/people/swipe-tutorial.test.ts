// The swipe's first-time tutorial (#1341): once a Pessoa finished or
// skipped it, her file keeps the day (`swipe_tutorial:`), and the link
// reads it to never show it again.
import { describe, expect, test } from 'vite-plus/test'
import {
  readPerson,
  swipeTutorialDone,
  swipeTutorialSeen,
} from '../../src/index.ts'
import { doc, useFixture } from '../fixture.ts'

const file = (slug: string) => doc('people', `${slug}.md`)

describe('the swipe tutorial', () => {
  test('is kept once, on today, and read back', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(swipeTutorialSeen('teo'))).toBeNull()

    const first = await fixture.ok(
      swipeTutorialDone({ person: 'teo', by: 'bruno' }),
    )
    expect(first).toEqual({ person: 'teo', date: '2026-11-20', new: true })
    expect(fixture.docs.read(file('teo'))).toMatch(
      /swipe_tutorial: '?2026-11-20'?\n/,
    )
    expect(await fixture.ok(swipeTutorialSeen('teo'))).toBe('2026-11-20')
    expect((await fixture.ok(readPerson(file('teo')))).swipeTutorial).toBe(
      '2026-11-20',
    )

    const again = await fixture.ok(swipeTutorialDone({ person: 'teo' }))
    expect(again).toEqual({ person: 'teo', date: '2026-11-20', new: false })
  })

  test('a Pessoa who never saw it has no swipe_tutorial key', async () => {
    const fixture = useFixture()
    expect(fixture.docs.read(file('bruno'))).not.toContain('swipe_tutorial')
  })
})
