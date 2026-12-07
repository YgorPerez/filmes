import { expect, test } from 'vite-plus/test'
import {
  billboardModel,
  nominateFilm,
  personVeto,
  recommend,
  recommendSession,
  readSession,
  sessionVersions,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const OWNER = { owner: 'bruno' }

/** An open Session of Bruno and Iara with 3 films, and 3 films that pass
 * for them but are not on it. */
const openWithOthers = async (fixture: ReturnType<typeof useFixture>) => {
  const opened = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
    undefined,
    OWNER,
  )
  const wider = await fixture.ok(
    // A film they saw would not pass the Session's "Só filmes que ninguém
    // viu", on by default (#996).
    recommend({ attendees: ['bruno', 'iara'], count: 12, unseen: true }),
  )
  const shown = new Set(opened.films.map((f) => f.id))
  const others = wider.films.filter((f) => !shown.has(f.id))
  return { opened, session: opened.session.id, others }
}

test('a nominated film that passes enters right after the Mantidos with its line', async () => {
  const fixture = useFixture()
  const { opened, session, others } = await openWithOthers(fixture)
  const film = others[0]!

  const redone = await fixture.ok(
    nominateFilm({ session, person: 'iara', film: film.id }),
    undefined,
    OWNER,
  )

  expect(redone.session).toMatchObject({ id: session, version: 2 })
  expect(redone.films.map((f) => f.id)).toEqual([
    ...opened.films.map((f) => f.id),
    film.id,
  ])
  const entered = redone.films[3]!
  expect(entered).toMatchObject({ position: 4, nominatedBy: ['iara'] })
  expect(entered.filmLines).toContainEqual(
    expect.objectContaining({ text: 'indicado por Iara' }),
  )
  expect(redone.dropped).toEqual([])
  const billboard = await fixture.ok(billboardModel({ session }))
  expect(billboard.films.find((f) => f.id === film.id)).toMatchObject({
    nomination: 'indicado por Iara',
  })
})

test('the Cartaz names whoever looks as "você" on her own Indicação (#935)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!.id
  await fixture.ok(
    nominateFilm({ session, person: 'iara', film }),
    undefined,
    OWNER,
  )

  const nominated = (billboard: { films: ReadonlyArray<{ id: string }> }) =>
    billboard.films.find((f) => f.id === film)
  const hers = await fixture.ok(billboardModel({ session }), undefined, {
    owner: 'iara',
  })
  expect(nominated(hers)).toMatchObject({ nomination: 'indicado por você' })
  const his = await fixture.ok(billboardModel({ session }), undefined, OWNER)
  expect(nominated(his)).toMatchObject({ nomination: 'indicado por Iara' })
})

test('a nominated film blocked by a Veto is refused with the reason, and nothing changes', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!
  await fixture.ok(
    personVeto({ person: 'iara', target: film.id, text: 'não vejo este' }),
  )

  const refused = await fixture.run(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: {
      code: 'invalid_usage',
      message: `${film.title} tem o Veto de Iara (não vejo este)`,
    },
  })
  const { frontmatter } = await fixture.ok(readSession(session))
  expect(sessionVersions(frontmatter)).toHaveLength(1)
})

test('a second nomination by the same Presente replaces the first', async () => {
  const fixture = useFixture()
  const { opened, session, others } = await openWithOthers(fixture)
  const [first, second] = others

  await fixture.ok(
    nominateFilm({ session, person: 'iara', film: first!.id }),
    undefined,
    OWNER,
  )
  const redone = await fixture.ok(
    nominateFilm({ session, person: 'iara', film: second!.id }),
    undefined,
    OWNER,
  )

  expect(redone.films.map((f) => f.id)).toEqual([
    ...opened.films.map((f) => f.id),
    first!.id,
    second!.id,
  ])
  expect(redone.films[3]).not.toHaveProperty('nominatedBy')
  expect(redone.films[4]).toMatchObject({ nominatedBy: ['iara'] })
})

test('a film already on the list only gets the line', async () => {
  const fixture = useFixture()
  const { opened, session } = await openWithOthers(fixture)
  const film = opened.films[1]!

  const redone = await fixture.ok(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(redone.films.map((f) => f.id)).toEqual(opened.films.map((f) => f.id))
  expect(redone.films[1]).toMatchObject({ nominatedBy: ['bruno'] })
})

test('only a Presente nominates', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)

  const outsider = await fixture.run(
    nominateFilm({ session, person: 'vera', film: others[0]!.id }),
    undefined,
    OWNER,
  )

  expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('the nomination carries over to the next redo of the Session', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!
  const nominated = await fixture.ok(
    nominateFilm({ session, person: 'iara', film: film.id }),
    undefined,
    OWNER,
  )

  const redone = await fixture.ok(
    recommendSession({
      session,
      attendees: ['bruno', 'iara'],
      keep: nominated.films.slice(1).map((f) => f.id),
    }),
    undefined,
    OWNER,
  )

  expect(redone.films.find((f) => f.id === film.id)).toMatchObject({
    nominatedBy: ['iara'],
  })
})
