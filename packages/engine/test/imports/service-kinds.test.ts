// Some sites number films and shows apart, so the same number there may be of either.
import { expect, test } from 'vite-plus/test'
import { coverage, stillThere } from '../../src/imports/service-agreement.ts'
import { leftThere, toldAll } from '../../src/imports/service-entry.ts'
import type { ServiceChange, ServiceTitle } from '../../src/index.ts'

const row = {
  id: 'tt1',
  kind: 'film',
  field: 'rated',
  value: 8,
  at: null,
  origin: 'finder',
  instant: 0,
  observed: { trakt: 8 },
} as const
const service = { id: 'trakt', numbers: ['imdb', 'tmdb', 'tvdb'] } as never
const readOf = (title: ServiceTitle) => {
  const changes: ServiceChange[] = [
    { change: 'rated', title, rating: 7, at: null },
  ]
  return { changes, complete: [title], cursor: null, whole: false }
}

test.each(['tvdb', 'tmdb'] as const)(
  'the %s number of a show says nothing of a film',
  (base) => {
    const ids = { [base]: '5' }
    const film: ServiceTitle = { kind: 'film', ids }
    const pending = { ...row, awaiting: { trakt: { before: null, ids } } }
    for (const [kind, is] of [
      ['film', true],
      ['show', false],
    ] as const) {
      const read = readOf({ kind, ids })
      expect([kind, stillThere(service, read)(pending)]).toEqual([kind, is])
      expect([kind, coverage(service, read)(pending)]).toEqual([kind, is])
      expect([kind, toldAll(read, film)]).toEqual([kind, is])
      expect([kind, leftThere(read, [film], [])?.rated ?? null]).toEqual([
        kind,
        is ? true : null,
      ])
    }
  },
)

test('an anime film that the service files as a show is the same by its IMDb number', () => {
  const ids = { imdb: 'tt1' }
  const read = readOf({ kind: 'show', ids })
  const pending = { ...row, awaiting: { trakt: { before: null, ids } } }
  expect(stillThere(service, read)(pending)).toBe(true)
  expect(leftThere(read, [{ kind: 'film', ids }], [])?.rated).toBe(true)
})

test('a Nota taken out of one entry leaves the one of another entry of the film', () => {
  const [one, other] = ['1', '2'].map((simkl): ServiceTitle => ({
    kind: 'film',
    ids: { simkl, imdb: 'tt1' },
  })) as [ServiceTitle, ServiceTitle]
  const leaves = (title: ServiceTitle) =>
    leftThere(
      {
        changes: [
          { change: 'rated', title: one, rating: 7, at: null },
          { change: 'state', title: one, state: 'completed', at: null },
          { change: 'unrated', title },
        ],
        complete: [one, other],
        cursor: null,
        whole: false,
      },
      [{ kind: 'film', ids: { imdb: 'tt1' } }],
      [],
    )?.rated
  expect([leaves(one), leaves(other)]).toEqual([false, true])
})
