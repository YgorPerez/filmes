import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeEngine, readSession, recommendSession } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import {
  ROOT,
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture'
import { zipOf } from '../../../packages/engine/test/imports/zip'
import { guestImportPostPath as importPath } from '#/content/guest-link'
import {
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import { guestImportAction, guestJoinAction } from './guest-link'
import { issueSessionLink, resolveSessionLink } from './session-link'

const ORIGIN = 'https://cinema.example'
const SAME = { origin: 'null', 'sec-fetch-site': 'same-origin' }

const post = (
  path: string,
  body: FormData | URLSearchParams,
  headers: Record<string, string> = SAME,
) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers, body })

async function linkSession(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  const session = opened.session.id
  const url = await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
  if (!url) throw new Error('Expected a Session link')
  const link = Object.fromEntries(new URL(url).searchParams) as {
    sessao: string
    chave: string
  }
  return { fixture, engine, database, session, link }
}

const joinAs = (
  setup: Awaited<ReturnType<typeof linkSession>>,
  fields: Record<string, string>,
  headers?: Record<string, string>,
) =>
  guestJoinAction(
    post(
      '/participar/entrar',
      new URLSearchParams({ ...setup.link, ...fields }),
      headers,
    ),
    setup.engine,
    setup.database,
    ORIGIN,
  )

test('"Não estou na lista" makes her a Presente and opens the link as her', async () => {
  const setup = await linkSession(useFixture())
  const { engine, database, session, link } = setup
  try {
    expect(
      (await joinAs(setup, { nome: 'Marina' }, { origin: 'https://x.example' }))
        .status,
    ).toBe(403)

    const joined = await joinAs(setup, { nome: 'Marina' })
    expect(joined.status).toBe(303)
    expect(joined.headers.get('location')).toBe(
      sessionLinkPath(session, link.chave, 'marina'),
    )
    const view = await resolveSessionLink(
      sessionLinkSearch({ ...link, presente: 'marina' }),
      engine,
      database,
      null,
    )
    expect(view?.selected).toMatchObject({
      person: 'marina',
      name: 'Marina',
      guest: true,
    })
    expect(view?.version).toBe(2)
    expect(view?.questions).toBeGreaterThan(0)

    const names = sessionLinkPath(session, link.chave)
    for (const [nome, refusal] of [
      ['Teo', 'existe'],
      ['', 'nome'],
      ['x'.repeat(41), 'longo'],
    ] as const)
      expect((await joinAs(setup, { nome })).headers.get('location')).toBe(
        `${names}&entrada=${refusal}`,
      )

    // A key that does not open the Session creates no one.
    const forged = await joinAs(setup, { nome: 'Rita', chave: 'x'.repeat(43) })
    expect(forged.headers.get('location')).toBe(
      sessionLinkPath(session, 'x'.repeat(43)),
    )
  } finally {
    await engine.dispose()
  }
})

const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

const olgaZip = () =>
  zipOf(
    readdirSync(OLGA)
      .filter((name) => name.endsWith('.csv'))
      .sort()
      .map((name) => [name, readFileSync(join(OLGA, name))] as const),
  )

const upload = (content: Uint8Array, name: string) => {
  const form = new FormData()
  form.set('acao', 'arquivo')
  form.set('arquivo', new File([Buffer.from(content)], name))
  return form
}

test('a guest brings her Letterboxd ZIP from the link, and only a guest', async () => {
  const setup = await linkSession(useFixture())
  const { fixture, engine, database, session, link } = setup
  try {
    await joinAs(setup, { nome: 'Olga' })
    const send = (person: string, body: FormData) =>
      guestImportAction(
        post(importPath(session, link.chave, person), body),
        engine,
        database,
        ORIGIN,
      )
    const page = `/participar/importar?sessao=${session}&chave=${link.chave}&presente=olga`

    // Teo was invited by the Dono: the link imports nothing for him.
    const teo = await send(
      'teo',
      upload(olgaZip(), 'letterboxd-olga-2026-11-20-utc.zip'),
    )
    expect(teo.headers.get('location')).toBe(
      sessionLinkPath(session, link.chave, 'teo'),
    )

    const wrong = await send('olga', upload(new Uint8Array([1, 2]), 'a.zip'))
    expect(wrong.headers.get('location')).toBe(`${page}&erro=origem`)

    const done = await send(
      'olga',
      upload(olgaZip(), 'letterboxd-olga-2026-11-20-utc.zip'),
    )
    const location = new URL(done.headers.get('location')!, ORIGIN)
    expect(location.pathname).toBe('/participar/importar')
    expect(location.searchParams.get('feito')).toBe('novo')
    expect(Number(location.searchParams.get('notas'))).toBeGreaterThan(0)
    // The Session was redone with her taste.
    const front = (await fixture.ok(readSession(session))).frontmatter
    expect((front.get('versions') as unknown[]).length).toBe(2)

    const again = await send(
      'olga',
      upload(olgaZip(), 'letterboxd-olga-2026-11-20-utc.zip'),
    )
    expect(
      new URL(again.headers.get('location')!, ORIGIN).searchParams.get('feito'),
    ).toBe('repetido')
  } finally {
    await engine.dispose()
  }
})
