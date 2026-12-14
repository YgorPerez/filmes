import { nominateFromGalleryInput } from '#/content/catalog-inputs'
import { command } from '../../test/domain-command'
// The Galeria's Indicação (#567) on the real engine fixture: the poster's
// menu lists the open Sessions where the logged-in Dono is a Presente, and
// nominating a film from it answers whether it entered, was already on the
// list, or why it was refused.
import {
  currentVersion,
  makeEngine,
  personVeto,
  readSession,
  recommend,
  recommendSession,
  shownFilms,
  type Engine,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import type { Viewer } from './gallery-rating'
import {
  nominateFromGalleryAction,
  nominationCheckAsOwner,
  nominationSessions,
} from './gallery-nominate'

const BRUNO: Viewer = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
}

const ORIGIN = 'http://localhost'

/** An open Session of Bruno and Teo, a film on its screen, and one that
 * passes for them but is not on it. */
async function openSession(fixture: Fixture) {
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  const wider = await fixture.ok(
    recommend({ attendees: ['bruno', 'teo'], count: 6 }),
  )
  const shown = new Set(opened.films.map((f) => f.id))
  return {
    session: opened.session.id,
    onList: opened.films[0]!,
    film: wider.films.find((f) => !shown.has(f.id))!,
  }
}

const nominate = (engine: Engine, session: string, film: string) => {
  const body = new URLSearchParams()
  body.append('sessao', session)
  body.append('filme', film)
  return nominateFromGalleryAction(
    command(nominateFromGalleryInput, {
      fields: body,
      headers: { origin: ORIGIN },
    }),
    BRUNO,
    engine,
    ORIGIN,
  ).then((answer) => answer.value)
}

async function withEngine<A>(
  fixture: Fixture,
  task: (engine: Engine) => Promise<A>,
) {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

test('the menu lists the open Sessions where she is a Presente, with the others', async () => {
  const fixture = useFixture()
  const { session } = await openSession(fixture)
  await withEngine(fixture, async (engine) => {
    expect(await nominationSessions(engine, 'bruno')).toEqual([
      { id: session, date: '2026-11-20', others: ['Teo'] },
    ])
    expect(await nominationSessions(engine, 'iara')).toEqual([])
  })
})

test('a film off the list enters the Session as hers', async () => {
  const fixture = useFixture()
  const { session, film } = await openSession(fixture)
  await withEngine(fixture, async (engine) => {
    expect(await nominate(engine, session, film.id)).toEqual({
      nominated: 'entrou',
    })
  })
  const { frontmatter } = await fixture.ok(readSession(session))
  expect(shownFilms(currentVersion(frontmatter)).map((f) => f.id)).toContain(
    film.id,
  )
})

test('a film already on the list is said so', async () => {
  const fixture = useFixture()
  const { session, onList } = await openSession(fixture)
  await withEngine(fixture, async (engine) => {
    expect(await nominate(engine, session, onList.id)).toEqual({
      nominated: 'na-lista',
    })
  })
})

test('a film a Veto keeps out is refused with the reason', async () => {
  const fixture = useFixture()
  const { session, film } = await openSession(fixture)
  await fixture.ok(
    personVeto({ person: 'teo', target: film.id, text: 'esse não' }),
  )
  await withEngine(fixture, async (engine) => {
    expect(await nominate(engine, session, film.id)).toEqual({
      refused: `${film.title}: Teo vetou este filme`,
    })
    expect(await nominate(engine, session, 'nada')).toEqual({
      error: 'pedido',
    })
  })
})

test('a Session she is not in is refused', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['iara', 'teo'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  const { film } = await openSession(fixture)
  await withEngine(fixture, async (engine) => {
    expect(await nominate(engine, opened.session.id, film.id)).toEqual({
      error: 'sessao',
    })
  })
})

test("the sheet's check marks the film a Veto keeps out, only in her Session (#1077)", async () => {
  const fixture = useFixture()
  const { session, film, onList } = await openSession(fixture)
  await fixture.ok(
    personVeto({ person: 'teo', target: film.id, text: 'esse não' }),
  )
  const other = await fixture.ok(
    recommendSession({ attendees: ['iara', 'teo'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  await withEngine(fixture, async (engine) => {
    expect(
      await nominationCheckAsOwner(engine, 'bruno', session, [
        film.id,
        onList.id,
      ]),
    ).toEqual({ [film.id]: 'Teo vetou este filme' })
    expect(
      await nominationCheckAsOwner(engine, 'bruno', other.session.id, [
        film.id,
      ]),
    ).toEqual({})
  })
})
