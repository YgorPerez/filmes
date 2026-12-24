import { describe, expect, test } from 'vite-plus/test'
import { join } from 'node:path'
import {
  makeEngine,
  recommendSession,
  recordFeedback,
  castVotes,
} from '@filmes/engine'
import { command } from '../../test/domain-command'
import { linkSeenCheckInput } from '#/content/form-fields'
import {
  useFixture as SeenCheckuseFixture,
  type Fixture as SeenCheckFixture,
} from '../../../packages/engine/test/fixture'
import { sessionLinkPath, sessionLinkSearch } from '#/content/paths'
import {
  linkSeenCheck,
  linkSeenCheckAction,
  sessionSeenCheck,
} from './session-votes'
import { issueSessionLink } from './session-link'

describe('seen-check', () => {
  const ORIGIN = 'https://cinema.example'

  const post = (
    path: string,
    fields: ReadonlyArray<[string, string]>,
    headers: Record<string, string> = { origin: ORIGIN },
  ) =>
    command(linkSeenCheckInput, {
      search: new URL(path, ORIGIN).searchParams,
      headers,
      fields: new URLSearchParams([...fields]),
    })

  async function openSession(fixture: SeenCheckFixture) {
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

  test('the Quem já viu? of an open Session, by Presente, and none once told', async () => {
    const fixture = SeenCheckuseFixture()
    const { engine, session } = await openSession(fixture)
    try {
      const before = await sessionSeenCheck(session, engine)
      const teo = before.find((p) => p.person === 'teo')!
      expect(teo.name).toBe('Teo')
      expect(teo.films[0]).toHaveProperty('poster')
      await fixture.ok(
        recordFeedback({ session, film: null }),
        {},
        { owner: 'bruno' },
      )
      expect(await sessionSeenCheck(session, engine)).toEqual([])
    } finally {
      await engine.dispose()
    }
  })

  test('on the Session link, Teo marks his own and only his own', async () => {
    const fixture = SeenCheckuseFixture()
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
        [`nota-${shown[0]!}`, '7'],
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
        ).to,
      ).toBe('/participar')
      expect(
        (
          await send([
            ['filme', 'nope'],
            ['nota-nope', '7'],
            ...fields.slice(0, 3),
          ])
        ).to,
      ).toBe(`${home}&vistos=erro`)
      // A film marked without its Nota is not recorded (#1542).
      expect((await send(fields.slice(0, 4))).to).toBe(`${home}&vistos=feito`)
      expect(
        (await linkSeenCheck(search('teo'), engine, database))!.films.map(
          (f) => f.id,
        ),
      ).toContain(shown[0])

      const done = await send(fields)
      // The marked film was on her list: one left it (#1226).
      expect(done.to).toBe(`${home}&vistos=feito&saiu=1`)
      const left = await linkSeenCheck(search('teo'), engine, database)
      expect(left!.films.map((f) => f.id)).not.toContain(shown[0])
    } finally {
      await engine.dispose()
    }
  })

  test('on the Session link, the films Teo voted on are not asked again', async () => {
    const fixture = SeenCheckuseFixture()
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
})
