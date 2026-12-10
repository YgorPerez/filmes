import { expect, test } from 'vite-plus/test'
import {
  billboardModel,
  filmDetails,
  nominateFilm,
  nominationCheck,
  personSeen,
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
      message: `${film.title}: Iara vetou este filme`,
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

test('a Veto on someone of the film names its target, not its text (#1077)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const details = await fixture.ok(
    filmDetails({ films: others.map((f) => f.id) }),
  )
  const index = details.findIndex((d) => d.crew.director.length > 0)
  const film = others[index]!
  const director = details[index]!.crew.director[0]!
  await fixture.ok(
    personVeto({ person: 'iara', target: director.id, text: 'odeio esse' }),
  )

  const refused = await fixture.run(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: {
      reason: 'nomination_refused',
      message: `${film.title}: Veto de Iara a ${director.name}`,
    },
  })
})

test('a film a Presente saw names who saw it, not the Restrição (#1077)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!
  await fixture.ok(personSeen({ person: 'iara', film: film.id }))

  const refused = await fixture.run(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: { message: `${film.title}: Iara já viu` },
  })
})

test('a film under the IMDb votes says the minimum, not its votes again (#1458)', async () => {
  const fixture = useFixture()
  const { session } = await openWithOthers(fixture)

  const refused = await fixture.run(
    // 600 votes on the IMDb, under the 1.000 of the minimum.
    nominateFilm({ session, person: 'bruno', film: 'tt9000106' }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: {
      message: 'Curta da Madrugada: poucos votos no IMDb (o mínimo é 1.000)',
    },
  })
})

test('the check says which films of a search would not enter, writing nothing (#1077)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const [passes, vetoed, seen] = others
  await fixture.ok(
    personVeto({ person: 'iara', target: vetoed!.id, text: 'não vejo este' }),
  )
  await fixture.ok(personSeen({ person: 'bruno', film: seen!.id }))

  const checked = await fixture.ok(
    nominationCheck({
      session,
      person: 'iara',
      films: [passes!.id, vetoed!.id, seen!.id],
    }),
    undefined,
    OWNER,
  )

  expect(checked.refusals).toEqual([
    {
      id: vetoed!.id,
      why: 'Iara vetou este filme',
      reason: `${vetoed!.title}: Iara vetou este filme`,
    },
    {
      id: seen!.id,
      why: 'Bruno já viu',
      reason: `${seen!.title}: Bruno já viu`,
    },
  ])
  const { frontmatter } = await fixture.ok(readSession(session))
  expect(sessionVersions(frontmatter)).toHaveLength(1)
})

test('only a Presente checks', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)

  const outsider = await fixture.run(
    nominationCheck({ session, person: 'vera', films: [others[0]!.id] }),
    undefined,
    OWNER,
  )

  expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })
})
