import { createECDH, generateKeyPairSync } from 'node:crypto'
import {
  addHouseholdMember,
  childBirthYearSet,
  failureReport,
  failures,
  makeEngine,
  pushSubscriptions,
  setFailureReportChoice,
  setHouseholdLogin,
  setProfilePin,
  subscribePush,
  type Engine,
  type KeptReport,
} from '@filmes/engine'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { keptReports } from '../../../packages/engine/test/failures/kept.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { jpeg } from '../../../packages/engine/test/failures/jpeg.ts'
import { playbackFile, rememberListing } from '../../server/playback-file'
import { cookiesOf } from '../../test/cookies'
import { protectedPair, tvCasa, tvOrigin, tvOwner } from '../../test/finder'
import type { Stream } from '../../server/addons/stremio'
import * as engines from './engine'
import {
  appFailure,
  appFailureReport,
  appFailures,
  serveFailureReports,
} from './operations'
import { serveHouseholdLogin } from './households'
import * as owners from './owners'
import { appPushSettings } from './push'

// `/api/falhas` (#2924): who may send a Relatório de falha, and whose it is.

const REPORT = {
  client: 'site',
  operation: 'playback',
  code: 'no_source',
  film: 'tt9000102',
}

/** Each test's own address, as Nginx gives it: the limit is of the process. */
let address = 0

async function site(fixture: Fixture, reports = 'on') {
  const engine = makeEngine(fixture.vars)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const owner = vi.spyOn(owners, 'currentOwner').mockResolvedValue(null)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  vi.stubEnv('FILMES_FAILURE_REPORTS', reports)
  onTestFinished(async () => {
    app.mockRestore()
    owner.mockRestore()
    vi.unstubAllEnvs()
    await engine.dispose()
  })
  const signed = await fixture.ok(
    signedUp({ sub: 'bruno-sub', email: tvOwner.email, name: 'Bruno' }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  const admin = await asAdmin(fixture)
  const here = `192.0.2.${++address}`
  const send = (
    body: unknown,
    headers: Record<string, string> = {},
    query = '',
  ) =>
    serveFailureReports(
      new Request(tvOrigin + '/api/falhas' + query, {
        method: 'POST',
        headers: { origin: tvOrigin, 'x-forwarded-for': here, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    )
  return {
    send,
    admin,
    /** What the server says before one leaves. */
    asks: async (who: string[], headers: Record<string, string> = {}) => {
      const query = new URLSearchParams(who.map((w) => ['quem', w]))
      const asked = await serveFailureReports(
        new Request(`${tvOrigin}/api/falhas?${query}`, { headers }),
      )
      const said = (await asked.json()) as object
      return { status: asked.status, ...said }
    },
    /** No run of the engine answers from here on. */
    breaks: () =>
      app.mockReturnValue({
        ...engine,
        run: async () => ({
          exitCode: 1,
          output: { error: { code: 'internal', message: 'locked' } },
        }),
      } as unknown as Engine),
    logIn: () => owner.mockResolvedValue(tvOwner),
    kept: () => keptReports(fixture, admin),
    /** The Casa's browser, and its cookie. */
    casa: async () => {
      await fixture.ok(
        setHouseholdLogin(tvCasa, 'sala-bruno', 'senha da sala'),
        {},
        { owner: 'bruno' },
      )
      const answer = await serveHouseholdLogin(
        new Request(tvOrigin + '/api/casa/entrar', {
          method: 'POST',
          headers: { origin: tvOrigin },
          body: new URLSearchParams({
            identificador: 'sala-bruno',
            senha: 'senha da sala',
          }),
        }),
        'entrar',
      )
      const cookie = cookiesOf(answer)
      if (!cookie) throw new Error('no Casa session')
      return { cookie }
    },
  }
}

test('a report is of the Conta that is logged in, whoever the body says, and names the torrent the browser never saw', async () => {
  const fixture = useFixture()
  const { send, logIn, kept } = await site(fixture)
  logIn()
  const torrent = { hash: 'C'.repeat(40), index: 3 }
  rememberListing(REPORT.film, [torrent as Stream])
  const answer = await send({
    account: 'someone-else',
    watchers: ['vera'],
    report: {
      ...REPORT,
      account: 'someone-else',
      file: { id: playbackFile(torrent) },
    },
  })
  expect(answer.status).toBe(204)
  expect(await answer.text()).toBe('')
  expect(await kept()).toMatchObject([
    {
      account: 'Bruno',
      report: {
        ...REPORT,
        file: { infoHash: 'c'.repeat(40), fileIndex: 3 },
      },
    },
  ])
  expect(JSON.stringify(await kept())).not.toContain('someone-else')
})

test('a visitor leaves no name, and nothing leaves of someone whose switch the server cannot tell', async () => {
  const { send, kept, asks, casa } = await site(useFixture())
  expect((await send({ watchers: [], report: REPORT })).status).toBe(204)
  const status = async (who: string[], headers = {}) =>
    (await send({ watchers: who, report: REPORT }, headers)).status
  // Only a page whose login ended names someone, and it waits for the login.
  const ended = { cookie: '__Host-session=gone' }
  const lost = { cookie: 'finder_casa=gone' }
  for (const [who, headers] of [
    [['bruno'], {}],
    [[], ended],
    [[], lost],
    [['iara'], lost],
  ] as const) {
    expect(await asks([...who], headers)).toMatchObject({ status: 503 })
    expect(await status([...who], headers)).toBe(503)
  }
  // Vera is no member of this Casa, and no wait would tell.
  const shared = await casa()
  expect(await asks(['vera'], shared)).toMatchObject({
    status: 200,
    automatic: false,
  })
  expect(await status(['vera'], shared)).toBe(403)
  expect((await kept()).map((r) => r.account)).toEqual([null])
})

test('on a Casa’s browser that names nobody, everyone’s switch counts, and so does a locked profile’s', async () => {
  const fixture = useFixture()
  const { send, asks, casa } = await site(fixture)
  const shared = await casa()
  expect(await asks([], shared)).toMatchObject({ automatic: true })
  await fixture.ok(setProfilePin('bruno', '0123'), {}, { owner: 'bruno' })
  expect(await asks(['bruno'], shared)).toMatchObject({
    automatic: true,
    words: false,
  })
  await fixture.ok(
    setFailureReportChoice({ person: 'bruno', automatic: false }),
  )
  for (const who of [[], ['bruno'], ['iara', 'bruno']]) {
    expect(await asks(who, shared)).toMatchObject({
      status: 200,
      automatic: false,
    })
    expect((await send({ watchers: who, report: REPORT }, shared)).status).toBe(
      403,
    )
  }
})

test('while the server cannot read her switch it says neither yes nor no', async () => {
  const { send, logIn, asks, breaks, kept } = await site(useFixture())
  logIn()
  breaks()
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => logged.mockRestore())
  expect((await asks([])).status).toBe(503)
  expect((await send({ watchers: [], report: REPORT })).status).toBe(503)
  // A paired device's Casa cannot be read either.
  const device = { authorization: `Bearer ${tvCasa}.${'x'.repeat(43)}` }
  expect((await asks(['bruno'], device)).status).toBe(503)
  vi.restoreAllMocks()
  expect(await kept()).toEqual([])
})

test('a torrent the client names is never kept, nor one listed for another title', async () => {
  const { send, kept } = await site(useFixture())
  const torrent = { hash: 'd'.repeat(40), index: 1 } as Stream
  const id = playbackFile(torrent)
  const named = { infoHash: 'e'.repeat(40), fileIndex: 7 }
  const from = async (client: string, film: string, file: object) => {
    const report = { ...REPORT, client, film, file: { ...named, ...file } }
    expect((await send({ watchers: [], report })).status).toBe(204)
    const [{ report: last }] = (await kept()) as [KeptReport]
    return last.file
  }
  expect(await from('site', 'tt9000101', { id })).toEqual({ id })
  rememberListing('tt9000103', [torrent])
  expect(await from('phone', 'tt9000102', { id })).toEqual({ id })
  expect(await from('phone', 'tt9000103', { id })).toEqual({
    id,
    infoHash: torrent.hash,
    fileIndex: 1,
  })
  expect(await from('tv', 'tt9000104', { name: 'Filme.mkv' })).toEqual({
    name: 'Filme.mkv',
  })
})

test('on a Casa’s browser the report is of the profile that watched, and of nobody for a child or one without a Conta', async () => {
  const fixture = useFixture()
  const { send, kept, casa } = await site(fixture)
  const bruno = { owner: 'bruno' }
  await fixture.ok(
    addHouseholdMember({ household: tvCasa, person: 'teo' }),
    {},
    bruno,
  )
  const shared = await casa()
  let film = 9000101
  const from = async (...watchers: string[]) => {
    const report = { ...REPORT, film: `tt${film++}` }
    expect((await send({ watchers, report }, shared)).status).toBe(204)
    return (await kept())[0]!.account
  }
  expect(await from('bruno')).toBe('Bruno')
  expect(await from('teo')).toBeNull()
  await fixture.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    bruno,
  )
  expect(await from('teo')).toBeNull()
  expect(await from('bruno', 'teo')).toBeNull()
})

test('off, the server says so and keeps nothing', async () => {
  const { send, logIn, kept } = await site(useFixture(), 'off')
  logIn()
  const asked = await serveFailureReports(new Request(tvOrigin + '/api/falhas'))
  expect(await asked.json()).toMatchObject({ automatic: false })
  expect((await send({ watchers: [], report: REPORT })).status).toBe(403)
  expect(await kept()).toEqual([])
})

test('the switch off on her Conta stops her login and her profile on a Casa’s browser, and leaves the others', async () => {
  const fixture = useFixture()
  const { send, logIn, kept, casa, admin, asks } = await site(fixture)
  await fixture.ok(
    setFailureReportChoice({ person: 'bruno', automatic: false }),
  )
  const shared = await casa()
  expect(await asks(['bruno'], shared)).toMatchObject({ automatic: false })
  expect(
    (await send({ watchers: ['bruno'], report: REPORT }, shared)).status,
  ).toBe(403)
  logIn()
  expect(await asks([])).toMatchObject({ status: 200, automatic: false })
  expect((await send({ watchers: [], report: REPORT })).status).toBe(403)
  expect(await kept()).toEqual([])
  // Nor does it count in a Falha.
  expect(await fixture.ok(failures, {}, admin)).toEqual([])
})

test('the button sends with the switch off, with her text and image, and a page that keeps failing leaves it room', async () => {
  const fixture = useFixture()
  const { send, logIn, admin, kept } = await site(fixture)
  await fixture.ok(
    setFailureReportChoice({ person: 'bruno', automatic: false }),
  )
  logIn()
  const image = jpeg().toString('base64')
  const sent = { report: REPORT, text: 'A legenda some', image }
  for (let i = 0; i < 30; i++)
    expect((await send({ report: REPORT })).status).toBe(403)
  expect((await send({ report: REPORT })).status).toBe(429)
  const answer = await send(sent, {}, '?botao=1')
  expect(answer.status).toBe(204)
  const [report] = await kept()
  expect(report).toMatchObject({
    account: 'Bruno',
    report: { ...REPORT, button: true, text: 'A legenda some' },
  })
  const whole = await fixture.ok(failureReport(report!.id), {}, admin)
  expect(Buffer.from(whole!.image!, 'base64').toString('latin1')).toContain(
    'pixels',
  )
  // Without the button, the same body is the old one: too long.
  const long = { ...sent, text: 'x'.repeat(40_000) }
  expect((await send(long, { 'x-forwarded-for': '192.0.2.250' })).status).toBe(
    400,
  )
})

test('the button takes no text or image from a child, nor on a Casa’s browser that has not said who is there', async () => {
  const fixture = useFixture()
  const { send, kept, casa } = await site(fixture)
  const bruno = { owner: 'bruno' }
  await fixture.ok(
    addHouseholdMember({ household: tvCasa, person: 'teo' }),
    {},
    bruno,
  )
  await fixture.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    bruno,
  )
  const shared = await casa()
  const words = async (who: string[], headers: Record<string, string> = {}) => {
    const query = new URLSearchParams(who.map((w) => ['quem', w]))
    const asked = await serveFailureReports(
      new Request(`${tvOrigin}/api/falhas?${query}`, { headers }),
    )
    const said = ((await asked.json()) as { words: boolean }).words
    const body = { watchers: who, report: REPORT, text: 'oi' }
    expect((await send(body, headers, '?botao=1')).status).toBe(204)
    expect((await kept())[0]!.report.text).toBe(said ? 'oi' : undefined)
    return said
  }
  expect(await words(['bruno'], shared)).toBe(true)
  expect(await words(['bruno', 'teo'], shared)).toBe(false)
  expect(await words([], shared)).toBe(false)
  expect(await words(['vera'], shared)).toBe(false)
  expect(await words([])).toBe(true)
  // Only a page whose login ended names someone, who may be a child.
  expect(await words(['teo'])).toBe(false)
})

test('a paired device reads and changes the strip and the switch of the profile in use, past her PIN', async () => {
  const fixture = useFixture()
  const { api, partial } = await protectedPair(fixture)
  const device = partial.split('.').slice(0, 2).join('.')
  const on = { reports: { automatic: true, notice: null } }
  const answer = async (token: string, body: object) => {
    const given = await api('relatorios', token, body)
    return { status: given.status, body: await given.json() }
  }
  expect(await answer(partial, { person: 'bruno' })).toEqual({
    status: 200,
    body: on,
  })
  expect(
    await answer(partial, { person: 'bruno', automatic: false }),
  ).toMatchObject({ body: { reports: { automatic: false } } })
  // Without her PIN, someone outside the Casa, and one without a Conta.
  expect((await answer(device, { person: 'bruno' })).status).toBe(403)
  expect((await answer(partial, { person: 'vera' })).status).toBe(400)
  expect(await answer(partial, { person: 'teo' })).toEqual({
    status: 200,
    body: { reports: null },
  })
})

test('a paired device reports for the profile in use, under her switch, and is never unpaired by the answer', async () => {
  const fixture = useFixture()
  const { send, kept } = await site(fixture)
  const { partial, complete } = await protectedPair(fixture)
  const device = partial.split('.').slice(0, 2).join('.')
  const report = {
    ...REPORT,
    client: 'tv',
    version: '1106',
    code: 'media_decoder_init_failed',
    device: {
      kind: 'tv',
      model: 'Google Chromecast HD',
      system: 'android',
      systemVersion: '14',
    },
  }
  let film = 100
  /** Another title each time: equal ones only count. */
  const from = async (token: string, ...watchers: string[]) => {
    const said = { ...report, film: `tt9000${++film}` }
    const answer = await send(
      { watchers, report: said },
      // As the app sends it: no page, no Origin.
      { origin: '', authorization: 'Bearer ' + token },
    )
    return { status: answer.status, kept: (await kept())[0] }
  }
  const leaves = async (token: string, who: string) => {
    const asked = await serveFailureReports(
      new Request(`${tvOrigin}/api/falhas?quem=${who}`, {
        headers: { authorization: 'Bearer ' + token },
      }),
    )
    return [asked.status, await asked.json()]
  }
  const both = await complete('0456')
  expect(await from(both, 'bruno', 'iara')).toMatchObject({
    status: 204,
    kept: { account: 'Bruno', report: { ...report, film: 'tt9000101' } },
  })
  // Her PIN was not given here: no name. Of another Casa: nothing.
  expect(await from(device, 'bruno')).toMatchObject({
    status: 204,
    kept: { account: null },
  })
  expect((await from(both, 'vera')).status).toBe(403)
  expect(await leaves(both, 'bruno')).toEqual([
    200,
    { automatic: true, words: true },
  ])
  // Locked here, she may be a child: no text and no image (#2928).
  expect(await leaves(device, 'bruno')).toEqual([
    200,
    { automatic: true, words: false },
  ])
  await fixture.ok(
    setFailureReportChoice({ person: 'bruno', automatic: false }),
  )
  // Her switch holds with or without her PIN.
  for (const token of [both, device]) {
    expect(await leaves(token, 'bruno')).toEqual([
      200,
      { automatic: false, words: token === both },
    ])
    expect((await from(token, 'bruno')).status).toBe(403)
  }
  // Signed out, or never paired: refused, never with what unpairs the app.
  for (const token of [`${tvCasa}.${'x'.repeat(43)}`, 'nobody', '']) {
    expect((await from(token, 'bruno')).status).toBe(403)
    // No answer about her switch: what waits on the device stays.
    expect(await leaves(token, 'bruno')).toEqual([
      503,
      { automatic: false, words: false },
    ])
  }
  expect(await kept()).toHaveLength(2)
})

test('a phone signed in to her Conta reports as she does on the site', async () => {
  const { send, kept } = await site(useFixture())
  const auth = vi.spyOn(owners, 'authFromEnvironment').mockReturnValue({
    oauth: {
      verifyAccessToken: async (token: string) => ({
        token,
        clientId: 'phone',
        scopes: [token === 'phone' ? 'finder' : 'mcp'],
        extra: { owner: tvOwner },
      }),
    },
  } as unknown as ReturnType<typeof owners.authFromEnvironment>)
  onTestFinished(() => auth.mockRestore())
  const status = async (token: string) => {
    const report = { ...REPORT, client: 'phone' }
    const headers = { origin: '', authorization: 'Bearer ' + token }
    return (await send({ watchers: [], report }, headers)).status
  }
  expect(await status('phone')).toBe(204)
  expect(await status('assistant')).toBe(403)
  expect(await kept()).toMatchObject([{ account: 'Bruno' }])
})

test('only a page of this site sends one, in a form the engine takes and not too long', async () => {
  const { send, logIn, kept } = await site(useFixture())
  logIn()
  const body = { watchers: [], report: REPORT }
  const status = async (...sent: Parameters<typeof send>) =>
    (await send(...sent)).status
  expect(await status(body, { origin: 'https://other.example' })).toBe(403)
  expect(await status(body, { 'sec-fetch-site': 'cross-site' })).toBe(403)
  expect(await status('not json')).toBe(400)
  expect(await status([])).toBe(400)
  expect(await status({ watchers: [], report: { code: 'x' } })).toBe(400)
  expect(await status({ ...body, more: 'x'.repeat(40_000) })).toBe(400)
  expect(await kept()).toEqual([])
})

test('what Operações reads refuses whoever is not an admin', async () => {
  const { send } = await site(useFixture())
  await send({ watchers: [], report: REPORT })
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => logged.mockRestore())
  expect(await appFailures()).toBeNull()
  expect(await appFailure(1)).toBeNull()
  expect(await appFailureReport(1)).toBeNull()
})

test('a device that sends too many waits, and another goes on', async () => {
  const { send, logIn, kept } = await site(useFixture())
  const body = { watchers: [], report: REPORT }
  for (let n = 0; n < 30; n++) expect((await send(body)).status).toBe(204)
  expect((await send(body)).status).toBe(429)
  const elsewhere = { 'x-forwarded-for': '198.51.100.7' }
  expect((await send(body, elsewhere)).status).toBe(204)
  // On an address many share, who is logged in is not held by the others.
  logIn()
  expect((await send(body)).status).toBe(204)
  expect(await kept()).toHaveLength(2)
})

test('an IPv6 device is limited by its network, and its neighbour is not', async () => {
  const { send } = await site(useFixture())
  const from = async (ip: string) =>
    (await send({ watchers: [], report: REPORT }, { 'x-forwarded-for': ip }))
      .status
  for (let n = 0; n < 30; n++)
    expect(await from(`2001:db8:0:7::${n.toString(16)}`)).toBe(204)
  expect(await from('2001:0db8:0000:0007:aaaa:bbbb:cccc:dddd')).toBe(429)
  expect(await from('2001:db8:0:8::1')).toBe(204)
  expect(await from('::ffff:198.51.100.90')).toBe(204)
})

test('a new failure is pushed to the admin at once, and its repeat is not', async () => {
  const fixture = useFixture()
  const { send, admin } = await site(fixture)
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  vi.stubEnv(
    'FILMES_VAPID_CHAVE',
    privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  )
  const browser = createECDH('prime256v1')
  browser.generateKeys()
  const subscribe = (person: string) =>
    fixture.ok(
      subscribePush(person, {
        endpoint: `https://push.example/${person}`,
        keys: {
          p256dh: browser.getPublicKey('base64url'),
          auth: Buffer.alloc(16).toString('base64url'),
        },
        device: 'Chrome no Android',
      }),
    )
  await subscribe(admin.owner!)
  await subscribe('iara')
  const pushed: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    pushed.push(url)
    // The browser is gone, so the admin's subscription goes too: the push
    // has ended when it has.
    return new Response(null, { status: 410 })
  })
  onTestFinished(() => void vi.unstubAllGlobals())
  const body = { watchers: [], report: REPORT }

  expect((await send(body)).status).toBe(204)
  await vi.waitFor(async () =>
    expect(await fixture.ok(pushSubscriptions(admin.owner!))).toEqual([]),
  )
  await subscribe(admin.owner!)
  expect((await send(body)).status).toBe(204)
  expect(pushed).toEqual([`https://push.example/${admin.owner}`])
})

test('only an admin is offered the notice of failures', async () => {
  await site(useFixture())
  const kinds = async (admin: boolean) =>
    (await appPushSettings({ person: 'bruno', admin }))!.kinds
  expect(await kinds(true)).toContain('failure')
  expect(await kinds(false)).toEqual([
    'reminder',
    'invite',
    'arrival',
    'newcomer',
    'release',
    'episode',
  ])
})
