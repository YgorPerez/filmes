import { join } from 'node:path'
import {
  castVotes,
  makeEngine,
  recommendSession,
  recordFeedback,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { sessionLinkPath } from '#/content/session-link-address'
import { sessionLinkSearch } from '#/content/session-link-address'
import {
  linkSeenCheck,
  linkSeenCheckAction,
  seenCheckAction,
  sessionSeenCheck,
} from './seen-check'
import { issueSessionLink } from './session-link'

const ORIGIN = 'https://cinema.example'

const post = (
  path: string,
  fields: ReadonlyArray<[string, string]>,
  headers: Record<string, string> = { origin: ORIGIN },
) =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers,
    body: new URLSearchParams([...fields]),
  })

async function openSession(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
    {},
    { owner: 'bruno' },
  )
  return {
    engine,
    session: opened.session.id,
    shown: opened.films.map((f) => f.id),
  }
}

test('the Dono marks what Teo has seen and the Session is redone without it', async () => {
  const fixture = useFixture()
  const { engine, session, shown } = await openSession(fixture)
  try {
    const before = await sessionSeenCheck(session, engine)
    const teo = before.find((p) => p.person === 'teo')!
    expect(teo.name).toBe('Teo')
    expect(teo.films[0]).toHaveProperty('poster')
    const page = `/sessoes/${session}`
    const answer = (
      fields: ReadonlyArray<[string, string]>,
      owner: { person: string } | null = { person: 'bruno' },
    ) =>
      seenCheckAction(
        post(`${page}/vistos`, fields),
        owner,
        session,
        engine,
        ORIGIN,
      )

    expect(
      (await answer([['presente', 'teo']], null)).headers.get('location'),
    ).toBe('/entrar')
    // Pronto with nothing marked records nothing.
    expect((await answer([['presente', 'teo']])).headers.get('location')).toBe(
      `${page}?feito=vistos-nenhum`,
    )
    // A Nota off the scale refuses the whole list.
    expect(
      (
        await answer([
          ['presente', 'teo'],
          ['filme', shown[0]!],
          [`nota-${shown[0]}`, '11'],
        ])
      ).headers.get('location'),
    ).toBe(`${page}?erro=indisponivel`)

    const done = await answer([
      ['presente', 'teo'],
      ['filme', shown[0]!],
      [`nota-${shown[0]}`, '8'],
      ['filme', shown[1]!],
      [`nota-${shown[1]}`, ''],
    ])
    expect(done.headers.get('location')).toBe(`${page}?feito=vistos&saiu=2`)
    const after = await sessionSeenCheck(session, engine)
    const left = after.find((p) => p.person === 'teo')!.films.map((f) => f.id)
    expect(left).not.toContain(shown[0])
    expect(left).not.toContain(shown[1])

    await fixture.ok(
      recordFeedback({ session, film: null }),
      {},
      { owner: 'bruno' },
    )
    expect(await sessionSeenCheck(session, engine)).toEqual([])
    expect(
      (
        await answer([
          ['presente', 'teo'],
          ['filme', shown[2]!],
        ])
      ).headers.get('location'),
    ).toBe(`${page}?erro=fechada`)
  } finally {
    await engine.dispose()
  }
})

test('on the Session link, Teo marks his own and only his own', async () => {
  const fixture = useFixture()
  const { engine, session, shown } = await openSession(fixture)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    const link = Object.fromEntries(new URL(url!).searchParams) as {
      sessao: string
      chave: string
    }
    const search = (presente?: string) =>
      sessionLinkSearch({ ...link, ...(presente && { presente }) })
    expect(await linkSeenCheck(search(), engine, database)).toBeNull()
    expect(
      await linkSeenCheck({ ...search('teo'), chave: 'x' }, engine, database),
    ).toBeNull()
    const mine = await linkSeenCheck(search('teo'), engine, database)
    expect(mine?.person).toBe('teo')
    expect(mine!.films.map((f) => f.id)).toContain(shown[0])

    const home = sessionLinkPath(session, link.chave, 'teo')
    const send = (
      fields: ReadonlyArray<[string, string]>,
      headers?: Record<string, string>,
    ) =>
      linkSeenCheckAction(
        post('/participar/vistos', fields, headers),
        engine,
        database,
        ORIGIN,
      )
    const fields: Array<[string, string]> = [
      ['sessao', link.sessao],
      ['chave', link.chave],
      ['presente', 'teo'],
      ['filme', shown[0]!],
    ]
    expect(
      (await send(fields, { origin: 'https://elsewhere.example' })).status,
    ).toBe(403)
    expect(
      (
        await send([
          ...fields.slice(0, 1),
          ['chave', 'x'.repeat(43)],
          ...fields.slice(2),
        ])
      ).headers.get('location'),
    ).toBe('/participar')
    expect(
      (await send([['filme', 'nope'], ...fields.slice(0, 3)])).headers.get(
        'location',
      ),
    ).toBe(`${home}&vistos=erro`)

    const done = await send(fields)
    // The marked film was on her list: one left it (#1226).
    expect(done.headers.get('location')).toBe(`${home}&vistos=feito&saiu=1`)
    const left = await linkSeenCheck(search('teo'), engine, database)
    expect(left!.films.map((f) => f.id)).not.toContain(shown[0])
  } finally {
    await engine.dispose()
  }
})

test('on the Session link, the films Teo voted on are not asked again', async () => {
  const fixture = useFixture()
  const { engine, session, shown } = await openSession(fixture)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    const search = sessionLinkSearch({
      ...Object.fromEntries(new URL(url!).searchParams),
      presente: 'teo',
    })
    const before = await linkSeenCheck(search, engine, database)
    expect(before!.films.map((f) => f.id)).toContain(shown[0])
    // His sim says what he thinks of it: Quem já viu? asks the rest.
    await fixture.ok(
      castVotes({
        session,
        person: 'teo',
        version: 1,
        votes: [{ film: shown[0]!, vote: 'yes' }],
      }),
    )
    const after = await linkSeenCheck(search, engine, database)
    const ids = after!.films.map((f) => f.id)
    expect(ids).not.toContain(shown[0])
    expect(ids.length).toBe(before!.films.length - 1)
  } finally {
    await engine.dispose()
  }
})
