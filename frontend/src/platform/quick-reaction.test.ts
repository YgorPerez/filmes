import { join } from 'node:path'
import {
  confirmTonight,
  makeEngine,
  recommendSession,
  recordedFeedback,
  sessionTonight,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { quickReactionPath } from '#/content/quick-reaction-address'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import {
  quickReactionAction,
  quickReactionLink,
  quickReactionPage,
} from './quick-reaction'

const ORIGIN = 'https://cinema.example'
const AS = { owner: 'bruno' }

const post = (
  session: string,
  person: string,
  fields: Record<string, string>,
  headers: Record<string, string> = { origin: ORIGIN },
) =>
  new Request(`${ORIGIN}${quickReactionPath(session, person)}/enviar`, {
    method: 'POST',
    headers,
    body: new URLSearchParams(fields),
  })

/** Bruno's open Session with Teo, and the Como foi link of each. */
async function opened(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
    {},
    AS,
  )
  const keyOf = async (person: string) => {
    const url = await quickReactionLink(
      session.id,
      person,
      engine,
      database,
      ORIGIN,
    )
    if (url === null) throw new Error('Expected a Como foi link')
    const parsed = new URL(url)
    expect(parsed.pathname).toBe(quickReactionPath(session.id, person))
    return parsed.searchParams.get('chave')!
  }
  /** Bruno confirms the suggested film for tonight. */
  const confirm = async () => {
    const suggested = await fixture.ok(sessionTonight(session.id))
    return fixture.ok(
      confirmTonight({ session: session.id, film: suggested!.film }),
      {},
      AS,
    )
  }
  return { engine, database, id: session.id, keyOf, confirm }
}

test('the Como foi link gives one Presente her Nota in one tap', async () => {
  const fixture = useFixture()
  const { engine, database, id, keyOf, confirm } = await opened(fixture)
  try {
    const teo = await keyOf('teo')
    const page = (person: string, chave: string, on = engine) =>
      quickReactionPage({ session: id, person, chave }, on, database)

    // No film yet: the Dono goes to Contar como foi, Teo waits, with
    // the way back to the Link da Sessão as her (#939).
    const waiting = await page('teo', teo)
    expect(waiting).toMatchObject({ state: 'noFilm', tell: null })
    expect(waiting.state === 'noFilm' && waiting.link).toMatch(
      new RegExp(`^/participar\\?sessao=${id}&chave=.+&presente=teo$`, 'u'),
    )
    expect(await page('bruno', await keyOf('bruno'))).toEqual({
      state: 'noFilm',
      tell: feedbackPath(id),
      link: null,
    })

    const { film, title } = await confirm()
    expect(await page('teo', teo)).toMatchObject({
      state: 'film',
      name: 'Teo',
      film: { id: film, title },
      rating: null,
      session: null,
      // Teo was on the list from the start: no guest's Trazer gosto.
      taste: null,
    })

    const sent = await quickReactionAction(
      post(id, 'teo', { chave: teo, nota: '8' }),
      id,
      'teo',
      engine,
      database,
      ORIGIN,
    )
    expect(sent.status).toBe(303)
    expect(sent.headers.get('location')).toBe(
      `${quickReactionPath(id, 'teo')}?chave=${teo}`,
    )
    expect(await page('teo', teo)).toMatchObject({ state: 'film', rating: 8 })
    expect(await fixture.ok(recordedFeedback(id))).toMatchObject({
      chosen: film,
      reactions: [{ person: 'teo', rating: 8 }],
    })
    // A Dono sees the way to the Session.
    expect(await page('bruno', await keyOf('bruno'))).toMatchObject({
      state: 'film',
      rating: null,
      session: sessionPath(id),
    })

    // Mudar: another Nota replaces hers.
    await quickReactionAction(
      post(id, 'teo', { chave: teo, nota: '6' }),
      id,
      'teo',
      engine,
      database,
      ORIGIN,
    )
    expect(await page('teo', teo)).toMatchObject({ rating: 6 })
  } finally {
    await engine.dispose()
  }
})

test('a tampered, borrowed or old key is refused', async () => {
  const fixture = useFixture()
  const { engine, database, id, keyOf } = await opened(fixture)
  try {
    const teo = await keyOf('teo')
    const page = (person: string, chave: string, on = engine) =>
      quickReactionPage({ session: id, person, chave }, on, database)
    const expired = { state: 'expired' }
    expect(await page('teo', `${teo.slice(0, -1)}x`)).toEqual(expired)
    expect(await page('bruno', teo)).toEqual(expired)
    expect(await page('teo', 'x')).toEqual(expired)
    expect(
      await quickReactionPage(
        { session: 'nada', person: 'teo', chave: teo },
        engine,
        database,
      ),
    ).toEqual(expired)

    // Valid 14 days from the day it was issued (the fixture's 2026-11-20).
    const on = (day: string) =>
      makeEngine({ ...fixture.vars, FILMES_HOJE: day })
    const later = on('2026-12-04')
    const tooLate = on('2026-12-05')
    try {
      expect(await page('teo', teo, later)).toMatchObject({
        state: 'noFilm',
        tell: null,
      })
      expect(await page('teo', teo, tooLate)).toEqual(expired)
    } finally {
      await later.dispose()
      await tooLate.dispose()
    }

    // A refused key, or another site's form, records nothing.
    const refused = await quickReactionAction(
      post(id, 'teo', { chave: `${teo.slice(0, -1)}x`, nota: '8' }),
      id,
      'teo',
      engine,
      database,
      ORIGIN,
    )
    expect(refused.status).toBe(303)
    expect(refused.headers.get('location')).toBe(
      `${quickReactionPath(id, 'teo')}?chave=${teo.slice(0, -1)}x`,
    )
    const elsewhere = await quickReactionAction(
      post(
        id,
        'teo',
        { chave: teo, nota: '8' },
        {
          origin: 'https://elsewhere.example',
        },
      ),
      id,
      'teo',
      engine,
      database,
      ORIGIN,
    )
    expect(elsewhere.status).toBe(403)
    expect(await fixture.ok(recordedFeedback(id))).toBeNull()
  } finally {
    await engine.dispose()
  }
})

test('Não vi records nothing, and a Nota without a film is refused', async () => {
  const fixture = useFixture()
  const { engine, database, id, keyOf, confirm } = await opened(fixture)
  try {
    const teo = await keyOf('teo')
    const send = (nota: string) =>
      quickReactionAction(
        post(id, 'teo', { chave: teo, nota }),
        id,
        'teo',
        engine,
        database,
        ORIGIN,
      )
    const back = `${quickReactionPath(id, 'teo')}?chave=${teo}`
    // No film yet: nothing to rate.
    expect((await send('8')).headers.get('location')).toBe(`${back}&erro=1`)
    expect((await send('nao-vi')).headers.get('location')).toBe(
      `${back}&erro=1`,
    )
    await confirm()
    expect((await send('nao-vi')).headers.get('location')).toBe(
      `${back}&nao-vi=1`,
    )
    expect((await send('11')).headers.get('location')).toBe(`${back}&erro=1`)
    expect(await fixture.ok(recordedFeedback(id))).toBeNull()
  } finally {
    await engine.dispose()
  }
})
