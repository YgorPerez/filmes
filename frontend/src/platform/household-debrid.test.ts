import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine, type DebridService } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { householdsFromEngine } from './households'
import { forgetServiceStatuses } from './household-services'
import { serviceClock } from '../../test/service-clock'

// The Casa's debrid key (#2134, map #2129): checked with the chosen service
// before it is kept, and its account and premium expiry read live. Each
// service's user endpoint answers from a stub, never the network.

const bruno = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.com',
  admin: false,
}
const vera = { ...bruno, person: 'vera', name: 'Vera', email: 'v@example.com' }
const casa = 'casa-do-bruno'
const KEY = 'fake-debrid-key'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

/** Each service's user endpoint, what it answers for a good key, for a key
 * it refuses, and the account it means. */
const SERVICES: {
  service: DebridService
  url: string
  active: () => Response
  refused: () => Response
  account: string
  premiumUntil: string
}[] = [
  {
    service: 'real-debrid',
    url: 'https://api.real-debrid.com/rest/1.0/user',
    active: () =>
      json({
        id: 1,
        username: 'casa-rd',
        type: 'premium',
        premium: 2592000,
        expiration: '2027-01-15T12:00:00.000Z',
      }),
    refused: () => json({ error: 'bad_token', error_code: 8 }, 401),
    account: 'casa-rd',
    premiumUntil: '2027-01-15',
  },
  {
    service: 'torbox',
    url: 'https://api.torbox.app/v1/api/user/me',
    active: () =>
      json({
        success: true,
        data: {
          email: 'casa@example.com',
          plan: 2,
          premium_expires_at: '2027-02-01T00:00:00Z',
        },
      }),
    refused: () => json({ success: false, error: 'BAD_TOKEN' }, 403),
    account: 'casa@example.com',
    premiumUntil: '2027-02-01',
  },
  {
    service: 'alldebrid',
    url: 'https://api.alldebrid.com/v4/user?agent=filmes',
    active: () =>
      json({
        status: 'success',
        data: {
          user: {
            username: 'casa-ad',
            isPremium: true,
            premiumUntil: 1803081600,
          },
        },
      }),
    refused: () =>
      json({
        status: 'error',
        error: {
          code: 'AUTH_BAD_APIKEY',
          message: 'The auth apikey is invalid',
        },
      }),
    account: 'casa-ad',
    premiumUntil: '2027-02-20',
  },
  {
    service: 'premiumize',
    url: 'https://www.premiumize.me/api/account/info',
    active: () =>
      json({
        status: 'success',
        customer_id: '424242',
        premium_until: 1803081600,
        limit_used: 0.1,
      }),
    refused: () => json({ status: 'error', message: 'Not logged in.' }),
    account: '424242',
    premiumUntil: '2027-02-20',
  },
]

/** The services as `answer` says; each address and key asked is kept. */
function debrid(answer: (url: string) => Promise<Response> | Response) {
  const asked: { url: string; key: string | null }[] = []
  vi.stubGlobal(
    'fetch',
    async (
      input: string | URL,
      init?: { headers?: Record<string, string> },
    ) => {
      const url = String(input)
      asked.push({
        url,
        key: init?.headers?.Authorization?.replace('Bearer ', '') ?? null,
      })
      return answer(url)
    },
  )
  return asked
}

beforeEach(() => {
  forgetServiceStatuses()
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
})

function useHouseholds(clock = serviceClock()) {
  const fixture = useFixture()
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  })
  onTestFinished(engine.dispose)
  return householdsFromEngine(engine, clock)
}

const save = (
  port: ReturnType<typeof useHouseholds>,
  service: DebridService,
  key = KEY,
) => port.act(casa, { kind: 'debrid', service, key }, bruno)

test.each(SERVICES)(
  'a $service key it takes is kept and reads as active, with the account and premium expiry',
  async ({ service, url, active, account, premiumUntil }) => {
    const port = useHouseholds()
    const asked = debrid(() => active())
    expect((await save(port, service)).exitCode).toBe(0)
    expect(asked).toEqual([{ url, key: KEY }])
    expect(await port.debrid(casa, bruno)).toMatchObject({
      exitCode: 0,
      output: [{ service }],
    })

    expect(await port.serviceStatus(casa, bruno)).toEqual({
      debrid: [
        {
          service,
          status: {
            state: 'active',
            detail: { service, account, premiumUntil },
          },
        },
      ],
    })
    expect(await port.serviceStatus(casa, vera)).toBeNull()
  },
)

test.each(SERVICES)(
  'a $service key it refuses, or a $service that is down, is not kept and comes back as the form refusal',
  async ({ service, refused }) => {
    const port = useHouseholds()
    let reply = refused
    debrid(() => reply())
    expect(await save(port, service)).toMatchObject({
      output: { error: { reason: 'debrid_refused' } },
    })
    reply = () => new Response(null, { status: 503 })
    expect(await save(port, service)).toMatchObject({
      output: { error: { reason: 'debrid_unavailable' } },
    })
    expect(await port.debrid(casa, bruno)).toEqual({
      exitCode: 0,
      output: [],
    })
  },
)

test.each(SERVICES)(
  'a saved $service key the service now refuses reads as refused, and a service that fails as unavailable',
  async ({ service, active, refused }) => {
    const port = useHouseholds()
    let reply = active
    debrid(() => reply())
    expect((await save(port, service)).exitCode).toBe(0)

    reply = refused
    expect(await port.serviceStatus(casa, bruno)).toEqual({
      debrid: [{ service, status: { state: 'refused' } }],
    })
    forgetServiceStatuses()
    reply = () => {
      throw new TypeError('fetch failed')
    }
    expect(await port.serviceStatus(casa, bruno)).toEqual({
      debrid: [{ service, status: { state: 'unavailable' } }],
    })
  },
)

test('an account without premium reads as active with no expiry', async () => {
  const port = useHouseholds()
  debrid(() => json({ id: 1, username: 'casa-rd', type: 'free', premium: 0 }))
  expect((await save(port, 'real-debrid')).exitCode).toBe(0)
  expect(await port.serviceStatus(casa, bruno)).toEqual({
    debrid: [
      {
        service: 'real-debrid',
        status: {
          state: 'active',
          detail: {
            service: 'real-debrid',
            account: 'casa-rd',
            premiumUntil: null,
          },
        },
      },
    ],
  })
})

test('a debrid service that does not answer in 5 s refuses the save, and nothing is kept', async () => {
  const clock = serviceClock()
  const port = useHouseholds(clock)
  debrid(() => new Promise<Response>(() => {}))
  clock.late = true
  expect(await save(port, 'torbox')).toMatchObject({
    output: { error: { reason: 'debrid_unavailable' } },
  })
  expect(clock.deadlines).toEqual([5000])
  expect(await port.debrid(casa, bruno)).toEqual({ exitCode: 0, output: [] })
})

test('the debrid status is kept 5 minutes, and saving or removing the key forgets it', async () => {
  const port = useHouseholds()
  const torbox = SERVICES.find((s) => s.service === 'torbox')!
  const asked = debrid(() => torbox.active())
  expect((await save(port, 'torbox')).exitCode).toBe(0)

  await port.serviceStatus(casa, bruno)
  await port.serviceStatus(casa, bruno)
  expect(asked).toHaveLength(2)

  expect((await save(port, 'torbox', 'other-key')).exitCode).toBe(0)
  await port.serviceStatus(casa, bruno)
  expect(asked.map((a) => a.key)).toEqual([KEY, KEY, 'other-key', 'other-key'])

  expect(
    (await port.act(casa, { kind: 'debrid-remove' }, bruno)).exitCode,
  ).toBe(0)
  expect(await port.serviceStatus(casa, bruno)).toEqual({})
})

/** The services saved, in the Casa's order. */
const saved = async (port: ReturnType<typeof useHouseholds>) => {
  const read = await port.debrid(casa, bruno)
  if (read.exitCode !== 0) throw new Error('the Casa does not open')
  return read.output.map(({ service }) => service)
}

/** Each service answers for a good key, except the ones in `down`. */
function working() {
  const down = new Map<string, () => Response>()
  debrid((url) => {
    const one = SERVICES.find((service) => service.url === url)!
    return (down.get(one.service) ?? one.active)()
  })
  return down
}

test('a second service joins the first, and one it refuses or that is down changes neither (#3447)', async () => {
  const port = useHouseholds()
  const down = working()
  expect((await save(port, 'real-debrid')).exitCode).toBe(0)
  expect((await save(port, 'torbox')).exitCode).toBe(0)
  expect(await port.serviceStatus(casa, bruno)).toMatchObject({
    debrid: [
      { service: 'real-debrid', status: { detail: { account: 'casa-rd' } } },
      {
        service: 'torbox',
        status: { detail: { account: 'casa@example.com' } },
      },
    ],
  })

  for (const { service, refused } of SERVICES) {
    down.set(service, refused)
    expect((await save(port, service, 'other-key')).exitCode).not.toBe(0)
    down.set(service, () => new Response(null, { status: 503 }))
    expect((await save(port, service, 'other-key')).exitCode).not.toBe(0)
  }
  expect(await saved(port)).toEqual(['real-debrid', 'torbox'])
})

test('a Dono orders the keys and removes one of them; a client that names none removes the first (#3447)', async () => {
  const port = useHouseholds()
  working()
  for (const service of ['real-debrid', 'torbox', 'alldebrid'] as const)
    await save(port, service)
  const services = ['torbox', 'alldebrid', 'real-debrid'] as const
  const reorder = (as: typeof bruno) =>
    port.act(casa, { kind: 'debrid-order', services: [...services] }, as)
  expect((await reorder(vera)).exitCode).not.toBe(0)
  expect(await saved(port)).toEqual(['real-debrid', 'torbox', 'alldebrid'])
  expect((await reorder(bruno)).exitCode).toBe(0)
  expect(await saved(port)).toEqual(services)

  await port.act(casa, { kind: 'debrid-remove', service: 'alldebrid' }, bruno)
  expect(await saved(port)).toEqual(['torbox', 'real-debrid'])
  await port.act(casa, { kind: 'debrid-remove' }, bruno)
  expect(await saved(port)).toEqual(['real-debrid'])
})
