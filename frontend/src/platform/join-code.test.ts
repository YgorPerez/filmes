import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeEngine,
  parseYaml,
  recommendSession,
  recordFeedback,
  yamlToJson,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { attemptLimit } from './attempt-limit'
import { joinCodeAction } from './join-code'
import { resolveSessionLink } from './session-link'
import { sessionLinkSearch } from '#/content/session-link-address'

const ORIGIN = 'https://cinema.example'
const SAME = { origin: 'null', 'sec-fetch-site': 'same-origin' }

async function setup(fixture: Fixture) {
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  const session = opened.session.id
  const text = readFileSync(
    join(fixture.data, 'sessions', `${session}.md`),
    'utf8',
  )
  const front = yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as { join_code: string }
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const limit = attemptLimit({ max: 5, windowMs: 60_000, waitMs: 60_000 })
  const type = (
    code: string,
    now = 0,
    headers: Record<string, string> = SAME,
  ) =>
    joinCodeAction(
      new Request(`${ORIGIN}/participar/codigo`, {
        method: 'POST',
        headers: { ...headers, 'x-forwarded-for': '203.0.113.7' },
        body: new URLSearchParams({ codigo: code }),
      }),
      engine,
      database,
      ORIGIN,
      limit,
      now,
    )
  return { fixture, engine, database, session, code: front.join_code, type }
}

test('the code typed in lower case lands on the Session link', async () => {
  const { engine, database, session, code, type } = await setup(useFixture())
  try {
    const answer = await type(code.toLowerCase())

    expect(answer.status).toBe(303)
    const location = answer.headers.get('location') ?? ''
    expect(location).toMatch(/^\/participar\?sessao=/u)
    const search = Object.fromEntries(new URL(location, ORIGIN).searchParams)
    const link = await resolveSessionLink(
      sessionLinkSearch(search),
      engine,
      database,
      null,
    )
    expect(link?.session).toBe(session)
  } finally {
    await engine.dispose()
  }
})

test('a told Session and an unknown code go back to the field, saying which', async () => {
  const { engine, session, code, type } = await setup(useFixture())
  try {
    expect((await type('ZZZZZZ')).headers.get('location')).toBe(
      '/participar?codigo=inexistente',
    )
    const told = await engine.run(recordFeedback({ session, film: null }))
    expect(told.exitCode).toBe(0)
    expect((await type(code)).headers.get('location')).toBe(
      '/participar?codigo=contada',
    )
  } finally {
    await engine.dispose()
  }
})

test('after five wrong codes in a minute, even the right one waits', async () => {
  const { engine, code, type } = await setup(useFixture())
  try {
    for (let n = 0; n < 4; n++) await type('ZZZZZZ', n * 1000)
    // The fifth wrong code says the wait at once (#1425).
    expect((await type('ZZZZZZ', 4000)).headers.get('location')).toBe(
      '/participar?codigo=espera&segundos=60',
    )

    expect((await type(code, 6000)).headers.get('location')).toBe(
      '/participar?codigo=espera&segundos=58',
    )
    expect((await type(code, 4000 + 60_000)).headers.get('location')).toMatch(
      /^\/participar\?sessao=/u,
    )
  } finally {
    await engine.dispose()
  }
})

test('a form of another site is refused', async () => {
  const { engine, code, type } = await setup(useFixture())
  try {
    const answer = await type(code, 0, {
      origin: 'https://other.example',
      'sec-fetch-site': 'cross-site',
    })
    expect(answer.status).toBe(403)
  } finally {
    await engine.dispose()
  }
})
