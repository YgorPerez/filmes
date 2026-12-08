// The Lista da Casa (#502): any member of the Casa puts a film on it or
// takes it off, and in a Session of that Casa each film on it gets a bonus
// on the Regra's score and the line "na lista da Casa (X pôs)", which is
// not a Fato and changes nobody's utility.

import { expect, test } from 'vite-plus/test'
import {
  addToHouseholdList,
  billboard,
  householdSeen,
  readHouseholdList,
  recordSeenBatch,
  recommendSession,
  removeFromHouseholdList,
  type Recommendation,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, weightsWith } from '../recommendation/support.ts'

const AS_BRUNO = { owner: 'bruno' }
const CASA = 'casa-do-bruno'
const JARDIM = 'tt9000301'
const PIADA = 'tt9005602'

const add = (fixture: Fixture, film: string, person?: string) =>
  fixture.ok(
    addToHouseholdList({
      household: CASA,
      film,
      ...(person !== undefined && { person }),
    }),
    undefined,
    AS_BRUNO,
  )

async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

const lineOf = (out: Recommendation, id: string) =>
  out.films
    .find((f) => f.id === id)
    ?.filmLines.find((l) => l.text.startsWith('na lista da Casa'))

const positionOf = (out: Recommendation, id: string) =>
  out.films.find((f) => f.id === id)?.position

test('a member puts films on the list, the latest first, and takes them off', async () => {
  const fixture = useFixture()
  await add(fixture, JARDIM)
  const listed = await add(fixture, PIADA, 'teo')

  expect(listed).toEqual({
    household: CASA,
    films: [
      {
        film: PIADA,
        title: 'Piada Pronta',
        year: expect.any(Number),
        addedBy: 'teo',
        addedByName: 'Teo',
        addedOn: '2026-11-20',
      },
      expect.objectContaining({ film: JARDIM, addedBy: 'bruno' }),
    ],
  })
  expect(fixture.docs.read(`households/${CASA}.md`)).toContain(
    `list:\n- {film: ${JARDIM}, added_by: bruno, added_on: 2026-11-20}\n`,
  )

  // Putting it again keeps who put it first.
  expect((await add(fixture, PIADA)).films[0]?.addedBy).toBe('teo')

  const left = await fixture.ok(
    removeFromHouseholdList({ household: CASA, film: PIADA }),
    undefined,
    AS_BRUNO,
  )
  expect(left.films.map((f) => f.film)).toEqual([JARDIM])
  expect(
    await fixture.ok(
      readHouseholdList({ household: CASA }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual(left)
  // A film not on the list changes nothing.
  expect(
    await fixture.ok(
      removeFromHouseholdList({ household: CASA, film: PIADA }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual(left)
})

test('only a member of the Casa changes its list, with a film of the Catálogo', async () => {
  const fixture = useFixture()
  expect(
    await errorOf(
      fixture.run(
        addToHouseholdList({ household: CASA, film: JARDIM }),
        undefined,
        { owner: 'vera' },
      ),
    ),
  ).toMatchObject({ code: 'unknown_household' })
  expect(
    await errorOf(
      fixture.run(
        addToHouseholdList({ household: CASA, film: JARDIM, person: 'rosa' }),
        undefined,
        AS_BRUNO,
      ),
    ),
  ).toMatchObject({ code: 'invalid_usage', reason: 'not_member' })
  expect(
    await errorOf(
      fixture.run(
        removeFromHouseholdList({
          household: CASA,
          film: JARDIM,
          person: 'rosa',
        }),
        undefined,
        AS_BRUNO,
      ),
    ),
  ).toMatchObject({ reason: 'not_member' })
  expect(
    await errorOf(
      fixture.run(
        addToHouseholdList({ household: CASA, film: 'tt0000000' }),
        undefined,
        AS_BRUNO,
      ),
    ),
  ).toMatchObject({ code: 'unknown_film' })
})

const forBrunoAndIara = (fixture: Fixture, household?: string) =>
  engineRecommendation(fixture, {
    attendees: ['bruno', 'iara'],
    count: 100,
    ...(household !== undefined && { household: household }),
  })

test('in a Session of the Casa, a film on its list gets the bonus and the line', async () => {
  const fixture = useFixture()
  const before = await forBrunoAndIara(fixture, CASA)
  const film = before.films.at(-1)!
  await add(fixture, film.id, 'teo')

  const after = await forBrunoAndIara(fixture, CASA)
  expect(lineOf(after, film.id)).toMatchObject({
    person: null,
    text: 'na lista da Casa (Teo pôs)',
    strength: 'strong',
    contribution: 0.2,
  })
  expect(positionOf(after, film.id)).toBeLessThan(film.position)
  // Nobody's utility moves.
  expect(after.films.find((f) => f.id === film.id)?.utility).toEqual(
    film.utility,
  )

  // Without the Casa, or once off the list, nothing.
  expect(lineOf(await forBrunoAndIara(fixture), film.id)).toBeUndefined()
  await fixture.ok(
    removeFromHouseholdList({ household: CASA, film: film.id }),
    undefined,
    AS_BRUNO,
  )
  const removed = await forBrunoAndIara(fixture, CASA)
  expect(lineOf(removed, film.id)).toBeUndefined()
  expect(positionOf(removed, film.id)).toBe(film.position)
})

test('the bonus is `[household_list] weight`', async () => {
  const fixture = useFixture()
  await add(fixture, JARDIM)
  const out = await engineRecommendation(
    fixture,
    { attendees: ['bruno', 'iara'], count: 100, household: CASA },
    weightsWith(
      fixture,
      '[household_list]\nweight = 0.2',
      '[household_list]\nweight = 0.5',
    ),
  )
  expect(lineOf(out, JARDIM)?.contribution).toBe(0.5)
})

test('a Casa that is gone pulls nothing', async () => {
  const fixture = useFixture()
  const out = await forBrunoAndIara(fixture, 'casa-que-nao-existe')
  expect(out.films.some((f) => lineOf(out, f.id))).toBe(false)
})

test('Só das listas keeps a film on the Lista da Casa with no Watchlist entry', async () => {
  const fixture = useFixture()
  await add(fixture, JARDIM)
  const only = (household?: string) =>
    engineRecommendation(fixture, {
      attendees: ['bruno', 'iara'],
      count: 100,
      watchlistOnly: true,
      ...(household !== undefined && { household: household }),
    })

  expect((await only(CASA)).films.map((f) => f.id)).toContain(JARDIM)
  expect((await only()).films.map((f) => f.id)).not.toContain(JARDIM)
})

test('the Session records its Casa, its redo keeps it, and the Cartaz says the line', async () => {
  const fixture = useFixture()
  await add(fixture, JARDIM, 'iara')
  const opened = await fixture.ok(
    recommendSession({
      attendees: ['bruno', 'iara'],
      count: 100,
      household: CASA,
      // Bruno has seen Jardim Suspenso; off, it stays and the redo keeps it off (#996).
      unseen: false,
    }),
  )
  const file = opened.session.file
  expect(fixture.docs.read(file)).toContain(`household: ${CASA}\n`)
  expect(fixture.docs.read(file)).toContain(
    'household_list: na lista da Casa (Iara pôs)',
  )

  const redone = await fixture.ok(
    recommendSession({
      attendees: ['bruno', 'iara'],
      count: 100,
      session: opened.session.id,
    }),
  )
  expect(lineOf(redone, JARDIM)?.text).toBe('na lista da Casa (Iara pôs)')

  const cartaz = await fixture.ok(billboard({ session: opened.session.id }))
  expect(cartaz.billboard.household).toBe(CASA)
  const card = cartaz.billboard.films.find((f) => f.id === JARDIM)
  expect(card?.householdList).toBe('na lista da Casa (Iara pôs)')
})

test('a list written by hand reads, and one that is not a list refuses', async () => {
  const fixture = useFixture()
  const file = `households/${CASA}.md`
  const head = fixture.docs.read(file).replace(/---\n$/, '')
  fixture.docs.write(
    file,
    `${head}list:\n- {film: tt0000001, added_by: quem-saiu, added_on: '2026-11-02'}\n---\n`,
  )
  expect(
    await fixture.ok(
      readHouseholdList({ household: CASA }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual({
    household: CASA,
    films: [
      {
        film: 'tt0000001',
        title: 'tt0000001',
        year: null,
        addedBy: 'quem-saiu',
        addedByName: 'quem-saiu',
        addedOn: '2026-11-02',
      },
    ],
  })

  fixture.docs.write(file, `${head}list: [tt9000301]\n---\n`)
  expect(
    await errorOf(
      fixture.run(readHouseholdList({ household: CASA }), undefined, AS_BRUNO),
    ),
  ).toMatchObject({ code: 'invalid_data' })
})

test('the Queremos ver search learns which members saw each film, and when', async () => {
  const fixture = useFixture()
  for (const person of ['teo', 'iara'])
    await fixture.ok(
      recordSeenBatch({ person, films: [{ film: PIADA }] }),
      undefined,
      AS_BRUNO,
    )

  const seen = await fixture.ok(
    householdSeen({ household: CASA, films: [PIADA, JARDIM, 'tt9000903'] }),
    undefined,
    AS_BRUNO,
  )

  // In the Casa's order; Bruno rated Jardim Suspenso in the fixture, and
  // nobody saw tt9000903.
  expect(seen.members).toEqual(['bruno', 'iara', 'teo'])
  expect(seen.films).toEqual({
    [PIADA]: [
      { person: 'iara', name: 'Iara', date: '2026-11-20' },
      { person: 'teo', name: 'Teo', date: '2026-11-20' },
    ],
    [JARDIM]: [{ person: 'bruno', name: 'Bruno', date: '2024-05-05' }],
  })
  expect(
    await errorOf(
      fixture.run(
        householdSeen({ household: CASA, films: [PIADA] }),
        undefined,
        { owner: 'vera' },
      ),
    ),
  ).toMatchObject({ code: 'unknown_household' })
})
