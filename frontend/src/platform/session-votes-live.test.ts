import { mutation } from './mutation.fixture'
// Each não saved the moment she taps it on the Link, its Desfazer, her
// batch from the list they rebuilt, and her Nada agradou? (#1586).
import { join } from 'node:path'
import {
  makeEngine,
  readSession,
  recommendSession,
  yamlToJson,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { sessionLinkSearch } from '#/content/session-link-address'
import { issueSessionLink } from './session-link'
import {
  saveNoByLink,
  undoNoByLink,
  voteAction,
  voteBatch,
} from './session-votes'

const ORIGIN = 'https://cinema.example'

async function linked(fixture: ReturnType<typeof useFixture>) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const first = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
    {},
    { owner: 'bruno' },
  )
  const session = first.session.id
  const url = await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
  if (!url) throw new Error('Expected a Session link')
  const link = Object.fromEntries(new URL(url).searchParams)
  const iara = sessionLinkSearch({ ...link, presente: 'iara' })
  const films = async () =>
    (await voteBatch(iara, engine, database, null))?.films.map((f) => f.id)
  return {
    engine,
    database,
    session,
    link,
    iara,
    films,
    ids: first.films.map((f) => f.id),
  }
}

test('her não counts at once and the list is rebuilt; Desfazer brings the film back', async () => {
  const { engine, database, iara, films, ids } = await linked(useFixture())
  const [a] = ids
  try {
    expect(await saveNoByLink(iara, a!, engine, database, null)).toEqual({
      ok: true,
      replacements: [],
    })
    // The batch reads the list once the redo of her não ran.
    const rebuilt = await films()
    expect(rebuilt).not.toContain(a)
    expect(rebuilt).toHaveLength(ids.length)

    const undone = await undoNoByLink(iara, a!, engine, database, null)
    expect(undone.ok).toBe(true)
    expect(undone.ok && undone.replacements).toHaveLength(1)
    expect(await films()).toContain(a)

    // Taken back, it is no não any more.
    expect(await undoNoByLink(iara, a!, engine, database, null)).toEqual({
      ok: false,
      closed: false,
    })
  } finally {
    await engine.dispose()
  }
})

test('her Nada agradou? redoes the list with what she asked for', async () => {
  const fixture = useFixture()
  const { engine, database, session, link, ids } = await linked(fixture)
  try {
    const body = new URLSearchParams([
      ['versao', '1'],
      ...ids.map((id) => ['deck', id]),
      ...ids.map((id) => ['nao', id]),
      ['pedir-clima', 'leve'],
    ])
    const answer = await voteAction(
      mutation(
        `${ORIGIN}/participar/votos?${new URLSearchParams({ ...link, presente: 'iara' })}`,
        {
          method: 'POST',
          headers: {
            origin: ORIGIN,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body,
        },
      ),
      engine,
      database,
      ORIGIN,
      null,
    )
    const to = new URL(answer.to ?? '', ORIGIN)
    expect(to.searchParams.get('feito')).toBe('pedido')
    const read = await fixture.ok(readSession(session))
    const context = read.frontmatter.get('context')
    expect(yamlToJson(context ?? null)).toMatchObject({ moods: ['leve'] })
  } finally {
    await engine.dispose()
  }
})
