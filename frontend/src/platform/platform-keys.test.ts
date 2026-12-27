import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  makeEngine,
  createHousehold,
  playbackGate,
  requestPlatformKey,
  setHouseholdPlayback,
  type DebridService,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { asAdmin, signUp } from '../../../packages/engine/test/data/accounts.ts'
import { tvCasa, tvOrigin } from '../../test/finder'
import { serviceClock } from '../../test/service-clock'
import { forgetServiceStatuses } from './household-services'
import { playbackHouseholdsPage } from './operations'
import {
  platformKeyAction,
  platformKeyStatuses,
  platformKeysPage,
  type PlatformKeyAction,
} from './platform-keys'

// The Chaves do Finder in Operações (#3448): the services answer from a
// stub, never the network.

const KEY = 'fake-platform-key'
const ADMIN = { admin: true }

const real = (username: string) =>
  Response.json({
    username,
    type: 'premium',
    expiration: '2027-01-15T12:00:00.000Z',
  })
const torbox = () =>
  Response.json({ success: true, data: { email: 'finder@example.org' } })

/** What each service answers; the keys asked are kept, with their address. */
function services(answer: (url: string) => Response) {
  const asked: string[] = []
  vi.stubGlobal(
    'fetch',
    (url: string, init: { headers: Record<string, string> }) => {
      asked.push(`${new URL(url).host} ${init.headers.Authorization}`)
      return new Promise<Response>((resolve) => {
        resolve(answer(url))
      })
    },
  )
  return asked
}
const both = (url: string) =>
  url.includes('real-debrid') ? real('finder-rd') : torbox()

/** Every line the server wrote. */
let logged: string[]
beforeEach(() => {
  forgetServiceStatuses()
  logged = []
  const spies = (['log', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    }),
  )
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore()
    vi.unstubAllGlobals()
  })
})

async function operations(fixture: Fixture) {
  const own = makeEngine({
    ...fixture.vars,
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  })
  onTestFinished(own.dispose)
  const as = (options: RunOptions) =>
    ({
      run: (effect: Parameters<Engine['run']>[0]) => own.run(effect, options),
    }) as Pick<Engine, 'run'>
  const engine = as(await asAdmin(fixture))
  const clock = serviceClock()
  const act = (
    action: PlatformKeyAction | null,
    owner: { admin: boolean } | null = ADMIN,
    origin = tvOrigin,
  ) =>
    platformKeyAction(
      { headers: new Headers({ origin }), action },
      owner,
      engine,
      tvOrigin,
      clock,
    )
  const save = (service: DebridService, key = KEY) =>
    act({ kind: 'save', service, key })
  return { engine, as, act, save, clock }
}

test('a key its service takes is kept, and its account and premium are read live', async () => {
  const { engine, save, clock } = await operations(useFixture())
  const asked = services(both)
  expect(await save('real-debrid')).toEqual({
    to: '/operacoes?feito=chave-salva#chaves-do-finder',
  })
  expect(asked).toEqual([`api.real-debrid.com Bearer ${KEY}`])
  await save('torbox', 'fake-torbox-key')

  const page = await platformKeysPage(engine)
  expect(page?.map((key) => key.service)).toEqual(['real-debrid', 'torbox'])
  const statuses = await platformKeyStatuses(engine, clock)
  expect(statuses).toEqual({
    'real-debrid': {
      state: 'active',
      detail: {
        service: 'real-debrid',
        account: 'finder-rd',
        premiumUntil: '2027-01-15',
      },
    },
    torbox: {
      state: 'active',
      detail: {
        service: 'torbox',
        account: 'finder@example.org',
        premiumUntil: null,
      },
    },
  })
  // No answer and no line of the log shows a key.
  for (const shown of [page, statuses, logged])
    expect(JSON.stringify(shown)).not.toMatch(/fake-/)
})

test('a key its service refuses, or a service that is down, keeps nothing and says why', async () => {
  const { engine, save } = await operations(useFixture())
  services(() => new Response(null, { status: 401 }))
  expect(await save('real-debrid')).toEqual({
    to: '/operacoes?erro=chave-recusada#chaves-do-finder',
  })
  services(() => new Response(null, { status: 503 }))
  expect(await save('real-debrid')).toEqual({
    to: '/operacoes?erro=servico-fora#chaves-do-finder',
  })
  expect(await platformKeysPage(engine)).toEqual([])
  expect(logged.join('\n')).not.toContain(KEY)
})

test('another key of the service takes the place of the first, and its account is read again', async () => {
  const { engine, save, clock } = await operations(useFixture())
  let account = 'first'
  const asked = services(() => real(account))
  await save('real-debrid')
  await platformKeyStatuses(engine, clock)
  // Kept for five minutes: a reload asks nothing.
  await platformKeyStatuses(engine, clock)
  expect(asked).toHaveLength(2)

  account = 'second'
  await save('real-debrid', 'fake-other-key')
  expect(await platformKeysPage(engine)).toHaveLength(1)
  expect(await platformKeyStatuses(engine, clock)).toMatchObject({
    'real-debrid': { detail: { account: 'second' } },
  })
  expect(asked.at(-1)).toBe('api.real-debrid.com Bearer fake-other-key')
})

test('a key that no longer opens says so, and no service is asked', async () => {
  const fixture = useFixture()
  const { save } = await operations(fixture)
  services(both)
  await save('torbox')
  const other = makeEngine({
    ...fixture.vars,
    FILMES_DEBRID_CHAVE: 'another-secret',
  })
  onTestFinished(other.dispose)
  const as = await asAdmin(fixture, 'second-admin')
  const asked = services(both)
  expect(
    await platformKeyStatuses(
      {
        run: (effect: Parameters<Engine['run']>[0]) => other.run(effect, as),
      } as Pick<Engine, 'run'>,
      serviceClock(),
    ),
  ).toEqual({ torbox: { state: 'unreadable' } })
  expect(asked).toEqual([])
})

test('the admin orders and removes the keys, and authorizes a Casa that plays', async () => {
  const fixture = useFixture()
  const { engine, act, save } = await operations(fixture)
  services(both)
  await save('real-debrid')
  await save('torbox')
  expect(await act({ kind: 'move', service: 'torbox', by: -1 })).toEqual({
    to: '/operacoes?feito=chave-movida#chaves-do-finder',
  })
  const order = async () =>
    (await platformKeysPage(engine))?.map((key) => key.service)
  expect(await order()).toEqual(['torbox', 'real-debrid'])
  expect(await act({ kind: 'remove', service: 'torbox' })).toEqual({
    to: '/operacoes?feito=chave-removida#chaves-do-finder',
  })
  expect(await order()).toEqual(['real-debrid'])

  const authorize = (enabled: boolean) =>
    act({ kind: 'authorize', household: tvCasa, enabled })
  expect(await authorize(true)).toEqual({
    to: '/operacoes?feito=autorizada#reproducao',
  })
  expect(await playbackHouseholdsPage(engine)).toMatchObject([
    { household: tvCasa, platformKeyOn: '2026-11-20' },
  ])
  expect(await authorize(false)).toEqual({
    to: '/operacoes?feito=desautorizada#reproducao',
  })
  await fixture.ok(
    setHouseholdPlayback({ household: tvCasa, enabled: false }),
    {},
    await asAdmin(fixture, 'closer'),
  )
  expect(await authorize(true)).toEqual({
    to: '/operacoes?erro=sem-reproducao#reproducao',
  })
})

test('the admin approves or refuses a Pedido da Chave do Finder, once (#4022)', async () => {
  const fixture = useFixture()
  const { engine, act } = await operations(fixture)
  const bruno = { owner: 'bruno' }
  const asking = async (name: string) => {
    const made = await fixture.ok(createHousehold({ name }), {}, bruno)
    await fixture.ok(requestPlatformKey(made), {}, bruno)
    return made.household
  }
  const approved = await asking('Aprovada')
  const refused = await asking('Recusada')
  const answer = (household: string, approve: boolean, owner = ADMIN) =>
    act({ kind: 'answer', household, approve }, owner)
  const casa = async (slug: string) =>
    (await playbackHouseholdsPage(engine))?.find((c) => c.household === slug)

  expect(await answer(approved, true, { admin: false })).toMatchObject({
    status: 403,
  })
  expect(await casa(approved)).toMatchObject({ keyRequestedOn: '2026-11-20' })
  expect(await answer(approved, true)).toEqual({
    to: '/operacoes?feito=pedido-aprovado#reproducao',
  })
  expect(await casa(approved)).toMatchObject({
    platformKeyOn: '2026-11-20',
    keyRequestedOn: null,
  })
  expect(await answer(refused, false)).toEqual({
    to: '/operacoes?feito=pedido-recusado#reproducao',
  })
  expect(await answer(refused, true)).toEqual({
    to: '/operacoes?erro=pedido-respondido#reproducao',
  })
  expect(await fixture.ok(playbackGate(refused))).toBe('off')
})

test('only an admin, from this site, reads or changes the keys', async () => {
  const fixture = useFixture()
  const { engine, as, act, clock } = await operations(fixture)
  const asked = services(both)
  const action = { kind: 'save', service: 'torbox', key: KEY } as const
  expect(await act(action, { admin: false })).toEqual({
    message: 'Só para admin',
    status: 403,
  })
  expect(await act(action, null)).toEqual({ to: '/entrar' })
  expect(await act(action, ADMIN, 'https://other.example')).toMatchObject({
    status: 403,
  })
  expect(await act(null)).toEqual({
    to: '/operacoes?erro=pedido#chaves-do-finder',
  })
  expect(asked).toEqual([])
  expect(await platformKeysPage(engine)).toEqual([])

  await act(action)
  const other = as((await signUp(fixture, 'other', 'Outra Pessoa')).as)
  expect(await platformKeysPage(other)).toBeNull()
  expect(await platformKeyStatuses(other, clock)).toBeNull()
})
