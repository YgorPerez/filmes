// Episode history (#513): each Pessoa marks the episodes of a Série de TV
// she watched. One watched episode makes the show Já visto; her Progresso is
// the furthest episode by (season, number), season 0 left out, and the next
// one in the Catalog; three or more rated episodes give the show a derived
// Nota when she has none of her own.

import { describe, expect, test } from 'vite-plus/test'
import {
  markEpisodes,
  personSeen,
  personView,
  progress,
  recommend,
  showEpisodes,
  unmarkEpisode,
  unmarkEpisodes,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716.
const VILA = 'tt9050701'

describe('episode history', () => {
  test('marking up to an episode gives the next one in progress', async () => {
    const fixture = useFixture()
    const marked = await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050712' }),
    )
    expect(marked.marked.map((e) => e.code)).toEqual(['T1E1', 'T1E2'])

    const out = await fixture.ok(progress({ person: 'iara' }))
    expect(out.shows).toEqual([
      expect.objectContaining({
        show: VILA,
        title: 'Vila Serena',
        last: expect.objectContaining({ episode: 'tt9050712', code: 'T1E2' }),
        next: expect.objectContaining({
          episode: 'tt9050713',
          season: 2,
          number: 1,
          code: 'T2E1',
          title: 'Inverno',
        }),
        watched: 2,
      }),
    ])
  })

  test('one watched episode makes the show Já visto, and unseen removes it', async () => {
    const fixture = useFixture()
    const ids = async (unseen: boolean) =>
      (
        await fixture.ok(
          recommend({ attendees: ['iara'], kind: 'show', count: 50, unseen }),
        )
      ).films.map((f) => f.id)
    expect(await ids(true)).toContain(VILA)

    await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
    )

    expect(await ids(true)).not.toContain(VILA)
    const out = await fixture.ok(
      recommend({ attendees: ['iara'], kind: 'show', count: 50 }),
    )
    const vila = out.films.find((f) => f.id === VILA)
    expect(vila?.evidence['iara']?.map((e) => e.text)).toContain('já viu')
  })

  test('three rated episodes give a derived Nota, which her own Nota of the show replaces', async () => {
    const fixture = useFixture()
    for (const [episode, rating] of [
      ['tt9050711', 6],
      ['tt9050712', 8],
      ['tt9050713', 9],
    ] as const)
      await fixture.ok(
        markEpisodes({
          person: 'iara',
          show: VILA,
          episodes: [episode],
          rating,
          date: `2026-11-1${rating}`,
        }),
      )
    const ratingOf = async () =>
      (await fixture.ok(personView('iara'))).ratings?.find(
        (r) => r.filmId === VILA,
      )
    // The median, 8 of 10, dated at the latest episode rating.
    expect(await ratingOf()).toMatchObject({
      rating: 4,
      date: '2026-11-19',
      kind: 'rating',
    })

    await fixture.ok(
      personSeen({
        person: 'iara',
        film: VILA,
        rating: '6/10',
        date: '2026-11-01',
      }),
    )
    expect(await ratingOf()).toMatchObject({ rating: 3, date: '2026-11-01' })
  })

  test('two rated episodes give no Nota', async () => {
    const fixture = useFixture()
    for (const [episode, rating] of [
      ['tt9050711', 6],
      ['tt9050712', 8],
    ] as const)
      await fixture.ok(
        markEpisodes({
          person: 'iara',
          show: VILA,
          episodes: [episode],
          rating,
        }),
      )
    const view = await fixture.ok(personView('iara'))
    expect(view.ratings?.some((r) => r.filmId === VILA)).toBe(false)
  })

  test('the last episode finishes the show; specials alone do not start it', async () => {
    const fixture = useFixture()
    const done = await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050715' }),
    )
    // Up to T3E1 in watching order: the special T0E1 is not in the way.
    expect(done.marked.map((e) => e.code)).toEqual([
      'T1E1',
      'T1E2',
      'T2E1',
      'T2E2',
      'T3E1',
    ])
    expect(done.progress).toBeNull()
    expect((await fixture.ok(progress({ person: 'iara' }))).shows).toEqual([])

    const special = await fixture.ok(
      markEpisodes({ person: 'rosa', show: VILA, episodes: ['tt9050716'] }),
    )
    expect(special.progress).toBeNull()
    expect((await fixture.ok(progress({ person: 'rosa' }))).shows).toEqual([])
  })

  test('unmarking an episode moves progress back', async () => {
    const fixture = useFixture()
    await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050713' }),
    )
    const out = await fixture.ok(
      unmarkEpisode({ person: 'iara', episode: 'tt9050713' }),
    )
    expect(out.removed).toBe(true)
    const shows = (await fixture.ok(progress({ person: 'iara' }))).shows
    expect(shows.map((s) => s.next.code)).toEqual(['T2E1'])
  })

  test('an episode of another show is refused', async () => {
    const fixture = useFixture()
    const out = await fixture.run(
      markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050721'] }),
    )
    expect(out.exitCode).toBe(2)
  })

  test('the rebuild loads the fixture history', async () => {
    const fixture = useFixture()
    const shows = (await fixture.ok(progress({ person: 'vera' }))).shows
    expect(shows).toEqual([
      expect.objectContaining({
        show: 'tt9050703',
        next: expect.objectContaining({ code: 'T2E1', title: 'Linha Nova' }),
      }),
    ])
  })

  test('a finished show is listed apart, with its last episode', async () => {
    const fixture = useFixture()
    await fixture.ok(
      markEpisodes({
        person: 'iara',
        show: VILA,
        upTo: 'tt9050715',
        date: '2026-11-10',
      }),
    )
    const out = await fixture.ok(progress({ person: 'iara' }))
    expect(out.shows).toEqual([])
    expect(out.finished).toEqual([
      expect.objectContaining({
        show: VILA,
        title: 'Vila Serena',
        last: expect.objectContaining({ code: 'T3E1', title: 'Despedida' }),
        watched: 5,
        date: '2026-11-10',
      }),
    ])
  })

  test("a show's episodes in watching order, specials and unnumbered left out", async () => {
    const fixture = useFixture()
    const out = await fixture.ok(showEpisodes({ show: VILA }))
    expect(out.episodes.map((e) => e.code)).toEqual([
      'T1E1',
      'T1E2',
      'T2E1',
      'T2E2',
      'T3E1',
    ])
    const film = await fixture.run(showEpisodes({ show: 'tt0000001' }))
    expect(film.exitCode).not.toBe(0)
  })

  test('unmarking several episodes at once undoes a marking', async () => {
    const fixture = useFixture()
    await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
    )
    const marked = await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050714' }),
    )
    const out = await fixture.ok(
      unmarkEpisodes({
        person: 'iara',
        episodes: marked.marked.map((e) => e.episode),
      }),
    )
    expect(out.removed).toEqual(['tt9050712', 'tt9050713', 'tt9050714'])
    const shows = (await fixture.ok(progress({ person: 'iara' }))).shows
    expect(shows.map((s) => s.next.code)).toEqual(['T1E2'])
  })
})
