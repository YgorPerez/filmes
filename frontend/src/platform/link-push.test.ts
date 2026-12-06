// The push opt-in of the Session link (#583, map #457): a Presente the
// link chose subscribes this browser for herself, signed as the Session's
// Dono, through `/participar/avisos`; the link never subscribes anyone
// else.
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { makeEngine, recommendSession } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { linkPushAction } from './link-push'
import { pushSettings } from './push'
import { issueSessionLink } from './session-link'

const ORIGIN = 'https://cinema.example'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const PHONE = {
  endpoint: 'https://push.example/phone',
  keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
}

const post = (body: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}/participar/avisos`, {
    method: 'POST',
    headers: {
      origin,
      'content-type': 'application/json',
      'user-agent': ANDROID,
    },
    body: JSON.stringify(body),
  })

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' })

async function linkSession(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 1 }),
    {},
    { owner: 'bruno' },
  )
  const session = opened.session.id
  const url = await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
  if (!url) throw new Error('Expected a Session link')
  const { sessao, chave } = Object.fromEntries(new URL(url).searchParams)
  const act = (body: Record<string, unknown>, origin?: string) =>
    linkPushAction(
      post({ sessao, chave, ...body }, origin),
      engine,
      database,
      ORIGIN,
    )
  return { engine, act }
}

test('the chosen Presente subscribes this browser for herself, signed as the Dono', async () => {
  const fixture = useFixture()
  git(fixture.data, 'init', '--quiet', '-b', 'master')
  git(fixture.data, 'add', '--all')
  git(
    fixture.data,
    '-c',
    'user.name=x',
    '-c',
    'user.email=x@x',
    'commit',
    '--quiet',
    '-m',
    'initial',
  )
  const { engine, act } = await linkSession(fixture)
  const status = { action: 'status', presente: 'teo', endpoint: PHONE.endpoint }

  expect(await (await act(status)).json()).toEqual({ subscribed: false })
  const on = await act({
    action: 'subscribe',
    presente: 'teo',
    subscription: PHONE,
  })
  expect(on.status).toBe(200)
  expect(await on.json()).toEqual({ subscribed: true })
  expect((await pushSettings('teo', engine))?.devices).toEqual([
    {
      endpoint: PHONE.endpoint,
      device: 'Chrome no Android',
      createdOn: '2026-11-20',
      kinds: null,
    },
  ])
  expect(git(fixture.data, 'log', '-1', '--format=%an|%s').trim()).toBe(
    'Bruno|push subscribe teo',
  )
  expect(await (await act(status)).json()).toEqual({ subscribed: true })
})

test('the link subscribes no one it did not choose', async () => {
  const { engine, act } = await linkSession(useFixture())
  const subscribe = (presente: string) =>
    act({ action: 'subscribe', presente, subscription: PHONE })

  // Iara is not among this Session's Presentes; the Dono who opened it is
  // never chosen by the link alone.
  expect((await subscribe('iara')).status).toBe(404)
  expect((await subscribe('bruno')).status).toBe(404)
  expect(
    (
      await linkPushAction(
        post({
          sessao: 'other',
          chave: 'x'.repeat(43),
          presente: 'teo',
          action: 'subscribe',
          subscription: PHONE,
        }),
        engine,
        join(useFixture().root, 'auth.sqlite'),
        ORIGIN,
      )
    ).status,
  ).toBe(404)
  expect((await pushSettings('iara', engine))?.devices).toEqual([])
  expect((await pushSettings('bruno', engine))?.devices).toEqual([])
})

test('refuses another site and a body it cannot read', async () => {
  const { engine, act } = await linkSession(useFixture())
  const body = { action: 'subscribe', presente: 'teo', subscription: PHONE }
  expect((await act(body, 'https://evil.example')).status).toBe(403)
  expect((await act({ ...body, subscription: { endpoint: 'x' } })).status).toBe(
    400,
  )
  expect((await act({ action: 'status', presente: 'teo' })).status).toBe(400)
  expect((await pushSettings('teo', engine))?.devices).toEqual([])
})

test('answers it is unavailable when her file cannot be read', async () => {
  const fixture = useFixture()
  const { act } = await linkSession(fixture)
  rmSync(join(fixture.data, 'people', 'teo.md'))
  const status = { action: 'status', presente: 'teo', endpoint: PHONE.endpoint }
  expect((await act(status)).status).toBe(503)
  const on = { action: 'subscribe', presente: 'teo', subscription: PHONE }
  expect((await act(on)).status).toBe(503)
})

test('a Session with no Dono on file still subscribes her, from a browser that does not say what it is', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 1 }),
  )
  const url = await issueSessionLink(
    opened.session.id,
    'bruno',
    engine,
    database,
    ORIGIN,
  )
  if (!url) throw new Error('Expected a Session link')
  const { sessao, chave } = Object.fromEntries(new URL(url).searchParams)
  const response = await linkPushAction(
    new Request(`${ORIGIN}/participar/avisos`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({
        sessao,
        chave,
        presente: 'teo',
        action: 'subscribe',
        subscription: PHONE,
      }),
    }),
    engine,
    database,
    ORIGIN,
  )
  expect(await response.json()).toEqual({ subscribed: true })
  expect((await pushSettings('teo', engine))?.devices).toHaveLength(1)
})
