import { guestJoinInput, joinCodeInput } from '#/content/link-mutations'
import { linkSagaInput } from '#/content/taste-inputs'
import { command } from '../../test/domain-command'
import { mutation } from '../../test/mutation'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeEngine,
  readSession,
  recommendSession,
  parseYaml,
  recordFeedback,
  yamlToJson,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import {
  ROOT,
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture'
import { zipOf } from '../../../packages/engine/test/imports/zip'
import {
  guestImportPath,
  guestImportPostPath as importPath,
  guestSagaPostPath,
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import { guestImportAction, guestJoinAction } from './imports'
import {
  linkSagaAction,
  linkSagaCards,
  linkSagaFilms,
  joinCodeAction,
  linkPushAction,
} from './join-code'
import { issueSessionLink, resolveSessionLink } from './session-link'
import { attemptLimit } from './auth'
import { execFileSync } from 'node:child_process'
import { pushSettings } from './push'
import { phoneVotesInput } from '#/content/billboard-mutations'
import { phoneDeal, phoneVoteAction } from './session-votes'

const ORIGIN = 'https://cinema.example'
const SAME = { origin: 'null', 'sec-fetch-site': 'same-origin' }

const post = (
  path: string,
  body: FormData | URLSearchParams,
  headers: Record<string, string> = SAME,
) =>
  mutation({
    search: new URL(path, ORIGIN).searchParams,
    headers,
    fields: body,
  })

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
    command(guestJoinInput, {
      fields: new URLSearchParams({ ...setup.link, ...fields }),
      headers: headers ?? SAME,
    }),
    setup.engine,
    setup.database,
    ORIGIN,
  )

type Setup = Awaited<ReturnType<typeof linkSession>>

/** A Session with its link, given to `body` and disposed after it. */
const withLink = (body: (setup: Setup) => Promise<void>) => async () => {
  const setup = await linkSession(useFixture())
  try {
    await body(setup)
  } finally {
    await setup.engine.dispose()
  }
}

test(
  '"Não estou na lista" makes her a Presente and opens her taste step first',
  withLink(async (setup) => {
    const { engine, database, session, link } = setup
    const joined = await joinAs(setup, { nome: 'Marina' })
    expect(joined.to).toBeDefined()
    // "Traga o seu gosto" before anything else (#1490).
    expect(joined.to).toBe(
      guestImportPath(session, link.chave, 'marina', { start: true }),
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
  }),
)

test(
  'a name the link refuses goes back to the names with why',
  withLink(async (setup) => {
    const { session, link } = setup
    expect(
      (await joinAs(setup, { nome: 'Marina' }, { origin: 'https://x.example' }))
        .status,
    ).toBe(403)
    const names = sessionLinkPath(session, link.chave)
    for (const [nome, refusal] of [
      // Iara is in filmes, not in this Session.
      ['Iara', 'existe'],
      ['', 'nome'],
      ['x'.repeat(41), 'longo'],
    ] as const)
      expect((await joinAs(setup, { nome })).to).toBe(
        `${names}&entrada=${refusal}`,
      )
    // A Presente's name, any case, says whose (#1099).
    expect((await joinAs(setup, { nome: '  teo ' })).to).toBe(
      `${names}&entrada=presente&quem=teo`,
    )
    // A key that does not open the Session creates no one.
    const forged = await joinAs(setup, { nome: 'Rita', chave: 'x'.repeat(43) })
    expect(forged.to).toBe(sessionLinkPath(session, 'x'.repeat(43)))
  }),
)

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

const OLGA_ZIP = 'letterboxd-olga-2026-11-20-utc.zip'

/** Olga joined by the link; `send` posts an import as `person`. */
const asGuest = (body: (setup: Setup, send: Send) => Promise<void>) =>
  withLink(async (setup) => {
    await joinAs(setup, { nome: 'Olga' })
    const { session, link, engine, database } = setup
    const send: Send = async (person, form) =>
      new URL(
        (
          await guestImportAction(
            post(importPath(session, link.chave, person), form),
            engine,
            database,
            ORIGIN,
          )
        ).to!,
        ORIGIN,
      )
    await body(setup, send)
  })

type Send = (person: string, form: FormData) => Promise<URL>

test(
  'the link imports nothing for someone the Dono invited',
  asGuest(async ({ session, link }, send) => {
    const teo = await send('teo', upload(olgaZip(), OLGA_ZIP))
    expect(`${teo.pathname}${teo.search}`).toBe(
      sessionLinkPath(session, link.chave, 'teo'),
    )
    const wrong = await send('olga', upload(new Uint8Array([1, 2]), 'a.zip'))
    expect(wrong.searchParams.get('erro')).toBe('origem')
  }),
)

test(
  'a guest says she saw a Saga: recorded with its Fonte, the Session redone (#1490)',
  asGuest(async ({ fixture, session, link, engine, database }) => {
    const olga = sessionLinkSearch({ ...link, presente: 'olga' })
    const cards = await linkSagaCards(olga, null, engine, database)
    expect(cards?.map((c) => c.label)).toContain('Trilogia do Cais')
    // Only the link's guest reads them.
    const teo = sessionLinkSearch({ ...link, presente: 'teo' })
    expect(await linkSagaCards(teo, null, engine, database)).toBeNull()
    const cais = await linkSagaFilms(olga, 'Q9016501', engine, database)
    expect(cais?.films.map((f) => f.id)).toEqual([
      'tt9016501',
      'tt9016502',
      'tt9016503',
      'tt9016504',
    ])
    // The sheet shows each film's cover (#1513): a poster or none.
    expect(cais?.films.every((f) => f.poster !== undefined)).toBe(true)
    const form = new FormData()
    form.set('saga', 'Q9016501')
    form.append('filme', 'tt9016501')
    form.append('filme', 'tt9016502')
    form.set('nota-tt9016502', '8')
    const sent = await linkSagaAction(
      command(linkSagaInput, {
        headers: SAME,
        fields: form,
        search: new URL(guestSagaPostPath(session, link.chave, 'olga'), ORIGIN)
          .searchParams,
      }),
      engine,
      database,
      ORIGIN,
    )
    const back = new URL(sent.to!, ORIGIN)
    expect(back.pathname).toBe('/participar')
    expect(back.searchParams.get('trouxe')).toBe('saga')
    expect(back.searchParams.get('filmes')).toBe('2')
    expect(back.searchParams.get('notas')).toBe('1')
    const seen = await linkSagaFilms(olga, 'Q9016501', engine, database)
    expect(seen?.films.map((f) => f.seen)).toEqual([true, true, false, false])
    const front = (await fixture.ok(readSession(session))).frontmatter
    expect((front.get('versions') as unknown[]).length).toBe(2)
  }),
)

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
      command(joinCodeInput, {
        headers: { ...headers, 'x-forwarded-for': '203.0.113.7' },
        fields: new URLSearchParams({ codigo: code }),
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

    expect(answer.to).toBeDefined()
    const location = answer.to ?? ''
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
    expect((await type('ZZZZZZ')).to).toBe('/participar?codigo=inexistente')
    const told = await engine.run(recordFeedback({ session, film: null }))
    expect(told.exitCode).toBe(0)
    expect((await type(code)).to).toBe('/participar?codigo=contada')
  } finally {
    await engine.dispose()
  }
})

test('after five wrong codes in a minute, even the right one waits', async () => {
  const { engine, code, type } = await setup(useFixture())
  try {
    for (let n = 0; n < 4; n++) await type('ZZZZZZ', n * 1000)
    // The fifth wrong code says the wait at once (#1425).
    expect((await type('ZZZZZZ', 4000)).to).toBe(
      '/participar?codigo=espera&segundos=60',
    )

    expect((await type(code, 6000)).to).toBe(
      '/participar?codigo=espera&segundos=58',
    )
    expect((await type(code, 4000 + 60_000)).to).toMatch(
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

// The push opt-in of the Session link (#583, map #457): a Presente the
// link chose subscribes this browser for herself, signed as the Session's
// Dono, through `/participar/avisos`; the link never subscribes anyone
// else.

const ANDROID =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const PHONE = {
  endpoint: 'https://push.example/phone',
  keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
}

const linkPushPost = (body: unknown, origin = ORIGIN) =>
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

async function linkPushLinkSession(fixture: Fixture) {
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
      linkPushPost({ sessao, chave, ...body }, origin),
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
  const { engine, act } = await linkPushLinkSession(fixture)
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
  const { engine, act } = await linkPushLinkSession(useFixture())
  const subscribe = (presente: string) =>
    act({ action: 'subscribe', presente, subscription: PHONE })

  // Iara is not among this Session's Presentes; the Dono who opened it is
  // never chosen by the link alone.
  expect((await subscribe('iara')).status).toBe(404)
  expect((await subscribe('bruno')).status).toBe(404)
  expect(
    (
      await linkPushAction(
        linkPushPost({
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
  const { engine, act } = await linkPushLinkSession(useFixture())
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
  const { act } = await linkPushLinkSession(fixture)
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

const START = { after: null, again: false, away: [] }

test('the Dono’s phone deals turns from her, the others’ sins first; a não swaps the film; other forms are refused', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const first = await fixture.ok(
      recommendSession({ attendees: ['iara', 'bruno'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    // The link's key, which the phone signs her link with.
    await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
    const deal = await phoneDeal(session, 'bruno', START, engine, database)
    expect(deal?.turns.map((p) => p.person)).toEqual(['bruno', 'iara'])
    expect(deal?.person).toBe('bruno')
    const [a, b] = deal?.films.map((f) => f.id) ?? []
    if (!a || !b) throw new Error('Expected two films')
    const post = (body: string[][], origin = ORIGIN) =>
      phoneVoteAction(
        command(phoneVotesInput, {
          headers: {
            origin,
          },
          fields: new URLSearchParams(body).toString(),
        }),
        { person: 'bruno' },
        session,
        engine,
        database,
        ORIGIN,
      )
    const bruno = [
      ['presente', 'bruno'],
      ['nao', a],
      ['sim', b],
    ]
    expect((await post(bruno, 'https://x')).status).toBe(403)
    expect(
      (
        await post([
          ['presente', 'lara'],
          ['nao', a],
        ])
      ).status,
    ).toBe(404)
    expect((await post(bruno)).status).toBe(204)

    // Iara's turn starts with Bruno's sim; his não is out of every deck.
    const next = await phoneDeal(
      session,
      'bruno',
      { after: 'bruno', again: false, away: [] },
      engine,
      database,
    )
    expect(next?.person).toBe('iara')
    expect(next?.films[0]).toMatchObject({ id: b, yes: ['bruno'] })
    expect(next?.films.map((f) => f.id)).not.toContain(a)

    // Iara away: Bruno is the one here, and his sim is the match.
    const alone = await phoneDeal(
      session,
      'bruno',
      { after: 'iara', again: false, away: ['iara'] },
      engine,
      database,
    )
    expect(alone?.person).toBe('bruno')
    expect(alone?.films.map((f) => f.id)).not.toContain(b)
  } finally {
    await engine.dispose()
  }
})
