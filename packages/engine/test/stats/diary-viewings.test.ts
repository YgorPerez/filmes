// Diário entries as Assistidas (#630, map #586): an entry with a watch day
// is an Assistida on that day, its Revisão a Reprise; "não lembro" is a Já
// visto only. A private entry counts in her own stats, not in the public
// ones.
import { expect, test } from 'vite-plus/test'
import {
  diaryAdd,
  personStats,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

/** Ana's Diário: O Farol de Areia on 2024-01-01 and again, a Revisão, on
 * 2024-03-05; Maré Baixa privately on 2024-01-09; Cidade de Vidro without a
 * day. */
const withAnaDiary = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const add = (fields: Parameters<typeof diaryAdd>[0]) =>
    fixture.ok(diaryAdd(fields), {}, ana.as)
  await add({ film: 'tt9000101', watched: '2024-01-01', rating: 8 })
  await add({ film: 'tt9000101', watched: '2024-03-05', rewatched: true })
  await add({
    film: 'tt9000102',
    watched: '2024-01-09',
    visibility: 'private',
  })
  await add({ film: 'tt9000103', watched: null })
  return { fixture, person: ana.person }
}

test('a Diário entry with a day is an Assistida in her year calendar', async () => {
  const { fixture, person } = await withAnaDiary(useFixture())

  const { calendar, totals } = await fixture.ok(
    personStats({ person, period: { year: 2024 } }),
  )

  expect(calendar.days).toEqual([
    { date: '2024-01-01', viewings: 1 },
    { date: '2024-01-09', viewings: 1 },
    { date: '2024-03-05', viewings: 1 },
  ])
  // The Revisão of 2024-03-05 is the Reprise; "não lembro" lands in no year.
  expect(calendar.repeats).toEqual({ first: 2, repeats: 1 })
  expect(calendar.years).toEqual([2024])
  // O Farol de Areia (112 min) twice and Maré Baixa (98 min).
  expect(totals).toMatchObject({ films: 2, minutes: 112 * 2 + 98 })

  // All time, the undated entry is still a Já visto.
  const all = await fixture.ok(personStats({ person, period: 'all' }))
  expect(all.totals.films).toBe(3)
})

test('a private Diário entry is out of the public stats', async () => {
  const { fixture, person } = await withAnaDiary(useFixture())

  const year = await fixture.ok(
    personStats({ person, period: { year: 2024 }, audience: 'public' }),
  )
  const all = await fixture.ok(
    personStats({ person, period: 'all', audience: 'public' }),
  )

  expect(year.calendar.days).toEqual([
    { date: '2024-01-01', viewings: 1 },
    { date: '2024-03-05', viewings: 1 },
  ])
  expect(year.totals).toMatchObject({ films: 1, minutes: 112 * 2 })
  expect(year.calendar.years).toEqual([2024])
  // Maré Baixa is a Já visto only through the private entry.
  expect(all.totals.films).toBe(2)
})
