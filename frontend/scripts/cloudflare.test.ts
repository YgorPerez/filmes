// `pnpm cloudflare` against a fake Cloudflare API: what a fresh zone needs,
// that a dry run changes nothing, that the apply reaches filmes' state and a
// second run finds nothing to do, and what it leaves alone.

import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vite-plus/test'
import {
  CACHE_RULES,
  FIREWALL_RULES,
  FORWARD_VARIABLE,
  HOST,
  OLD_HOST,
  PROXIED_HOSTS,
  realIpConf,
  runCommand,
  SETTINGS,
  TOKEN_VARIABLE,
  ZONE,
} from './cloudflare.ts'

const TOKEN = 'test-token-not-real'

type Record_ = {
  id: string
  name: string
  type: string
  proxied: boolean
  proxiable: boolean
  content?: string
}

const OWNER_MAILBOX = 'owner-mailbox@example.test'

type Address = { id: string; email: string; verified: string | null }
type EmailRule = {
  id?: string
  name?: string
  matchers?: { type: string; field?: string; value?: string }[]
  actions?: { type: string; value?: string[] }[]
  enabled?: boolean
}

/** A zone as the owner's wizard leaves it: records imported, defaults on. */
function fakeZone(
  overrides: {
    settings?: Record<string, { value: string; editable?: boolean } | undefined>
    records?: Record_[]
    rules?: unknown[] | undefined
    emailRouting?: { enabled: boolean; status: string }
    addresses?: Address[]
    emailRules?: EmailRule[]
    tokenWithoutEmail?: boolean
    firewall?: unknown[]
    tokenWithoutWaf?: boolean
  } = {},
) {
  const settings: Record<
    string,
    { value: string; editable?: boolean } | undefined
  > = {
    ssl: { value: 'full' },
    always_use_https: { value: 'off' },
    brotli: { value: 'on' },
    http3: { value: 'off' },
    early_hints: { value: 'off' },
    ...overrides.settings,
  }
  const records: Record_[] = overrides.records ?? [
    { id: 'r1', name: ZONE, type: 'A', proxied: false, proxiable: true },
    {
      id: 'r2',
      name: `www.${ZONE}`,
      type: 'CNAME',
      proxied: false,
      proxiable: true,
    },
    { id: 'r3', name: HOST, type: 'A', proxied: false, proxiable: true },
    {
      id: 'r9',
      name: OLD_HOST,
      type: 'A',
      proxied: true,
      proxiable: true,
    },
    {
      id: 'r4',
      name: `saude.${ZONE}`,
      type: 'A',
      proxied: true,
      proxiable: true,
    },
    {
      id: 'r5',
      name: `stats.${ZONE}`,
      type: 'A',
      proxied: false,
      proxiable: true,
    },
    {
      id: 'r6',
      name: `rsend.${ZONE}`,
      type: 'A',
      proxied: true,
      proxiable: true,
    },
    {
      id: 'r7',
      name: ZONE,
      type: 'MX',
      content: '_dc-mx.old-host.temestudo.cloud',
      proxied: false,
      proxiable: false,
    },
    {
      id: 'r8',
      name: ZONE,
      type: 'TXT',
      content: 'google-site-verification=abc',
      proxied: false,
      proxiable: false,
    },
    {
      id: 'r10',
      name: `rsend.${ZONE}`,
      type: 'MX',
      content: 'feedback.forge.rmta.net',
      proxied: false,
      proxiable: false,
    },
    {
      id: 'r11',
      name: `rsend.${ZONE}`,
      type: 'TXT',
      content: 'v=spf1 include:_spf.forge.rmta.net ~all',
      proxied: false,
      proxiable: false,
    },
  ]
  const emailRouting = overrides.emailRouting ?? {
    enabled: false,
    status: 'unconfigured',
  }
  const addresses: Address[] = overrides.addresses ?? []
  const emailRules: EmailRule[] = overrides.emailRules ?? [
    {
      id: 'catch',
      name: 'catch-all',
      matchers: [{ type: 'all' }],
      actions: [{ type: 'drop' }],
      enabled: true,
    },
  ]
  let rules = 'rules' in overrides ? overrides.rules : undefined
  let firewall = overrides.firewall
  const calls: string[] = []
  const reply = (
    status: number,
    result: unknown,
    error: { code: number; message: string } = {
      code: status,
      message: 'nope',
    },
  ) =>
    new Response(
      JSON.stringify(
        status < 400
          ? { success: true, errors: [], result }
          : { success: false, errors: [error] },
      ),
      { status },
    )
  type Body = {
    value?: string
    proxied?: boolean
    rules?: object[]
    email?: string
  } & EmailRule
  type Route = (method: string, found: RegExpMatchArray, body: Body) => Response
  const setting: Route = (method, [, id], body) => {
    const current = settings[id]
    if (!current) return reply(404, null)
    if (method === 'PATCH' && body.value) current.value = body.value
    return reply(200, { id, ...current })
  }
  const record: Route = (method, [, id], body) => {
    const found = records.find((r) => r.id === id)
    if (!found) return reply(404, null)
    if (method === 'DELETE') records.splice(records.indexOf(found), 1)
    else found.proxied = Boolean(body.proxied)
    return reply(200, found)
  }
  /** Enabling adds Cloudflare's MX and SPF at the root, and refuses while
   * another MX or SPF is there, as Cloudflare does. A `name` is only for a
   * subdomain: the root's own name is refused, as the live API did (#2592). */
  const routing: Route = (method, _, body) => {
    if (method === 'GET') return reply(200, { ...emailRouting })
    if (body.name !== undefined)
      return reply(400, null, {
        code: 2007,
        message: `Invalid Input: must be a subdomains of ${ZONE}`,
      })
    const root = records.filter((r) => r.name === ZONE)
    if (
      root.some(
        (r) =>
          (r.type === 'MX' && !r.content?.endsWith('.mx.cloudflare.net')) ||
          (r.type === 'TXT' && r.content?.startsWith('v=spf1')),
      )
    )
      return reply(400, null)
    for (const n of [1, 2, 3])
      records.push({
        id: `mx${n}`,
        name: ZONE,
        type: 'MX',
        content: `route${n}.mx.cloudflare.net`,
        proxied: false,
        proxiable: false,
      })
    records.push({
      id: 'spf',
      name: ZONE,
      type: 'TXT',
      content: 'v=spf1 include:_spf.mx.cloudflare.net ~all',
      proxied: false,
      proxiable: false,
    })
    Object.assign(emailRouting, { enabled: true, status: 'ready' })
    return reply(200, emailRouting)
  }
  const address: Route = (method, _, body) => {
    if (overrides.tokenWithoutEmail) return reply(403, null)
    if (method === 'GET') return reply(200, addresses)
    const added = {
      id: `a${addresses.length}`,
      email: body.email ?? '',
      verified: null,
    }
    addresses.push(added)
    return reply(200, added)
  }
  /** A rule may only forward to a confirmed destination, as Cloudflare
   * answers (#2592). */
  const emailRule: Route = (method, [, id], body) => {
    if (method === 'GET') return reply(200, emailRules)
    const { matchers, actions, enabled, name } = body
    const unconfirmed = (actions ?? [])
      .flatMap((a) => a.value ?? [])
      .some((to) => !addresses.find((a) => a.email === to)?.verified)
    if (unconfirmed)
      return reply(400, null, {
        code: 2054,
        message: 'Destination address is not verified',
      })
    const rule = { matchers, actions, enabled, name }
    if (method === 'POST')
      emailRules.push({ id: `e${emailRules.length}`, ...rule })
    else Object.assign(emailRules.find((r) => r.id === id) ?? {}, rule)
    return reply(200, rule)
  }
  /** The rules as Cloudflare keeps them, with the fields it adds. */
  const kept = (body: Body) =>
    (body.rules ?? []).map((r, i) => ({
      id: `rule${i}`,
      version: '1',
      last_updated: '2026-12-06',
      ...r,
    }))
  const cacheRules: Route = (method, _, body) => {
    if (method === 'PUT') rules = kept(body)
    return rules ? reply(200, { rules }) : reply(404, null)
  }
  const firewallRules: Route = (method, _, body) => {
    if (overrides.tokenWithoutWaf) return reply(403, null)
    if (method === 'PUT') firewall = kept(body)
    return firewall ? reply(200, { rules: firewall }) : reply(404, null)
  }
  const routes: [RegExp, Route][] = [
    [
      /^\/zones\?name=temestudo\.cloud$/,
      () => reply(200, [{ id: 'z1', account: { id: 'acc1' } }]),
    ],
    [/^\/zones\/z1\/email\/routing(?:\/dns)?$/, routing],
    [/^\/zones\/z1\/email\/routing\/rules(?:\/(\w+))?(?:\?.*)?$/, emailRule],
    [/^\/accounts\/acc1\/email\/routing\/addresses(?:\?.*)?$/, address],
    [/^\/zones\/z1\/settings\/(\w+)$/, setting],
    [/^\/zones\/z1\/dns_records\?/, () => reply(200, records)],
    [/^\/zones\/z1\/dns_records\/(\w+)$/, record],
    [
      /\/rulesets\/phases\/http_request_cache_settings\/entrypoint$/,
      cacheRules,
    ],
    [
      /\/rulesets\/phases\/http_request_firewall_custom\/entrypoint$/,
      firewallRules,
    ],
  ]
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(url).replace('https://api.cloudflare.com/client/v4', '')
    calls.push(`${method} ${path}`)
    if (new Headers(init?.headers).get('authorization') !== `Bearer ${TOKEN}`)
      return reply(403, null)
    const body = (
      typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    ) as Body
    for (const [pattern, route] of routes) {
      const found = path.match(pattern)
      if (found) return route(method, found, body)
    }
    return reply(404, null)
  }) as typeof fetch
  return {
    fetcher,
    calls,
    settings,
    records,
    emailRouting,
    addresses,
    emailRules,
    rules: () => rules as { ref?: string; id?: string }[] | undefined,
    firewall: () => firewall as { ref?: string }[] | undefined,
  }
}

async function run(
  zone: ReturnType<typeof fakeZone>,
  argv: string[] = [],
  env: NodeJS.ProcessEnv = { [FORWARD_VARIABLE]: OWNER_MAILBOX },
) {
  const lines: string[] = []
  await runCommand({
    argv,
    env: { [TOKEN_VARIABLE]: TOKEN, ...env },
    fetch: zone.fetcher,
    say: (line) => lines.push(line),
  })
  return lines.join('\n')
}

const writes = (calls: string[]) => calls.filter((c) => !c.startsWith('GET'))

describe('pnpm cloudflare', () => {
  test('a dry run says what a fresh zone needs and changes nothing', async () => {
    const zone = fakeZone()
    const out = await run(zone)
    expect(out).toContain('would   ssl: full → strict')
    expect(out).toContain('would   http3: off → on')
    expect(out).toContain('would   early_hints: off → on')
    expect(out).toContain(`would   A ${ZONE}: DNS only → proxied`)
    expect(out).toContain(`would   CNAME www.${ZONE}: DNS only → proxied`)
    expect(out).toContain(`would   A ${HOST}: DNS only → proxied`)
    expect(out).toContain(`ok      A ${OLD_HOST}: proxied`)
    expect(out).toContain(`ok      A saude.${ZONE}: proxied`)
    expect(out).toContain(`would   A stats.${ZONE}: DNS only → proxied`)
    expect(out).toContain(`would   A rsend.${ZONE}: proxied → DNS only`)
    expect(out).toContain('would   cache rules')
    expect(out).toContain('Dry run: nothing changed.')
    expect(writes(zone.calls)).toEqual([])
  })

  test('--apply reaches the state, and a second run has nothing to change', async () => {
    const zone = fakeZone()
    await run(zone, ['--apply'])
    for (const [id, value] of SETTINGS)
      expect(zone.settings[id]?.value).toBe(value)
    expect(SETTINGS).toContainEqual(['early_hints', 'on'])
    expect(zone.records.filter((r) => r.proxied).map((r) => r.name)).toEqual([
      ...PROXIED_HOSTS,
    ])
    expect(zone.records.find((r) => r.name === `rsend.${ZONE}`)?.proxied).toBe(
      false,
    )
    expect(zone.rules()?.map((r) => r.ref)).toEqual(
      CACHE_RULES.map((r) => r.ref),
    )

    zone.calls.length = 0
    expect(await run(zone, ['--apply'])).toContain(
      `${ZONE}: nothing to change.`,
    )
    expect(writes(zone.calls)).toEqual([])
  })
})

const PRIVACY = `privacidade@${ZONE}`

describe('Email Routing for the privacy address', () => {
  test('a dry run plans the routing, keeps the subdomain mail, and never prints the mailbox', async () => {
    const zone = fakeZone()
    const out = await run(zone)
    expect(out).toContain(
      `would   MX ${ZONE} _dc-mx.old-host.temestudo.cloud: remove, Email Routing takes the root MX`,
    )
    expect(out).toContain('would   email routing: enable')
    expect(out).toContain(
      `would   email destination ${FORWARD_VARIABLE}: add, Cloudflare e-mails it a link to confirm`,
    )
    expect(out).toContain(
      `skip    email rule ${PRIVACY} → ${FORWARD_VARIABLE}: waiting for the destination to be confirmed`,
    )
    expect(out).not.toContain(`rsend.${ZONE}: remove`)
    expect(out).not.toContain(OWNER_MAILBOX)
    expect(writes(zone.calls)).toEqual([])
  })

  test('--apply forwards the privacy address and a second run has nothing to change', async () => {
    const zone = fakeZone()
    const out = await run(zone, ['--apply'])
    expect(out).not.toContain(OWNER_MAILBOX)
    expect(zone.emailRouting).toEqual({ enabled: true, status: 'ready' })
    const mx = zone.records.filter((r) => r.type === 'MX')
    expect(mx.map((r) => `${r.name} ${r.content}`)).toEqual([
      `rsend.${ZONE} feedback.forge.rmta.net`,
      `${ZONE} route1.mx.cloudflare.net`,
      `${ZONE} route2.mx.cloudflare.net`,
      `${ZONE} route3.mx.cloudflare.net`,
    ])
    expect(
      zone.records.some((r) => r.content === 'google-site-verification=abc'),
    ).toBe(true)
    expect(zone.addresses.map((a) => a.email)).toEqual([OWNER_MAILBOX])
    expect(zone.emailRules.map((r) => r.name)).toEqual(['catch-all'])

    zone.calls.length = 0
    const again = await run(zone, ['--apply'])
    expect(again).toContain(`${ZONE}: nothing to change.`)
    expect(again).toContain(
      `ok      email destination ${FORWARD_VARIABLE}: waiting for the Owner to confirm`,
    )
    expect(again).toContain(
      `skip    email rule ${PRIVACY} → ${FORWARD_VARIABLE}: waiting for the destination to be confirmed`,
    )
    expect(writes(zone.calls)).toEqual([])

    const [destination] = zone.addresses
    if (destination) destination.verified = '2026-12-21T10:00:00Z'
    const confirmed = await run(zone, ['--apply'])
    expect(confirmed).not.toContain(OWNER_MAILBOX)
    expect(confirmed).toContain(
      `change  email rule ${PRIVACY} → ${FORWARD_VARIABLE}: add`,
    )
    expect(zone.emailRules).toContainEqual(
      expect.objectContaining({
        matchers: [{ type: 'literal', field: 'to', value: PRIVACY }],
        actions: [{ type: 'forward', value: [OWNER_MAILBOX] }],
        enabled: true,
      }),
    )
    expect(zone.emailRules[0]?.name).toBe('catch-all')
    expect(await run(zone, ['--apply'])).toContain(
      `${ZONE}: nothing to change.`,
    )
  })

  test('a rule that forwards elsewhere is pointed at the mailbox again', async () => {
    const zone = fakeZone({
      emailRouting: { enabled: true, status: 'ready' },
      addresses: [
        { id: 'a0', email: OWNER_MAILBOX, verified: '2026-12-21T10:00:00Z' },
      ],
      emailRules: [
        {
          id: 'e0',
          name: 'old',
          matchers: [{ type: 'literal', field: 'to', value: PRIVACY }],
          actions: [{ type: 'forward', value: ['someone@example.test'] }],
          enabled: true,
        },
      ],
    })
    const out = await run(zone)
    expect(out).toContain(
      `ok      email destination ${FORWARD_VARIABLE}: confirmed`,
    )
    expect(out).toContain(
      `would   email rule ${PRIVACY} → ${FORWARD_VARIABLE}: change`,
    )
    await run(zone, ['--apply'])
    expect(zone.emailRules).toHaveLength(1)
    expect(zone.emailRules[0]?.actions).toEqual([
      { type: 'forward', value: [OWNER_MAILBOX] },
    ])
  })

  test('refuses a root SPF it would have to merge', async () => {
    const zone = fakeZone()
    zone.records.push({
      id: 'spf0',
      name: ZONE,
      type: 'TXT',
      content: 'v=spf1 include:mail.example.test ~all',
      proxied: false,
      proxiable: false,
    })
    await expect(run(zone)).rejects.toThrow(`an SPF record on ${ZONE}`)
  })

  test("a token without Email Routing's permissions points to the wizard", async () => {
    const zone = fakeZone({ tokenWithoutEmail: true })
    await expect(run(zone)).rejects.toThrow('cloudflare-email-wizard.sh')
  })

  test('without the mailbox, says so and plans the rest', async () => {
    const zone = fakeZone()
    const out = await run(zone, [], {})
    expect(out).toContain(
      `skip    email routing: ${FORWARD_VARIABLE} is not set (cloudflare-email-wizard.sh)`,
    )
    expect(out).toContain('would   ssl: full → strict')
  })
})

describe('Cloudflare cache policy', () => {
  test("keeps the zone's other cache rules", async () => {
    const other = {
      id: 'theirs',
      ref: 'temestudo_rule',
      description: 'not ours',
      expression: `(http.host eq "${ZONE}")`,
      action: 'set_cache_settings',
      action_parameters: { cache: true },
      enabled: true,
    }
    const zone = fakeZone({ rules: [other] })
    await run(zone, ['--apply'])
    expect(zone.rules()?.map((r) => r.ref)).toEqual([
      'temestudo_rule',
      ...CACHE_RULES.map((r) => r.ref),
    ])
  })

  test('the Finder is the app, and its old name stays proxied to redirect (#1807)', () => {
    expect(HOST).toBe('finder.temestudo.cloud')
    expect(OLD_HOST).toBe('cinema.temestudo.cloud')
    expect(PROXIED_HOSTS.has(HOST)).toBe(true)
    expect(PROXIED_HOSTS.has(OLD_HOST)).toBe(true)
  })

  test('never caches anything on the old name, the redirect included', () => {
    const [assets, rest] = CACHE_RULES
    expect(assets.expression).not.toContain(OLD_HOST)
    expect(rest.expression).toContain(`(http.host eq "${OLD_HOST}")`)
    expect(rest.action_parameters).toEqual({ cache: false })
  })

  test('only caches the hashed files and font faces of the Finder, and nothing else of it', () => {
    const [assets, rest] = CACHE_RULES
    expect(assets.action_parameters).toMatchObject({
      cache: true,
      edge_ttl: { mode: 'respect_origin' },
    })
    expect(assets.expression).toContain('"/assets/"')
    expect(assets.expression).toContain('".woff2"')
    expect(rest.action_parameters).toEqual({ cache: false })
    expect(rest.expression).toContain(
      assets.expression.replace(' and (', ' and not ('),
    )
    for (const rule of CACHE_RULES)
      expect(rule.expression).toContain(`"${HOST}"`)
  })

  test('a setting Cloudflare fixed, or Brotli without its switch, is not a change', async () => {
    const zone = fakeZone({
      settings: { brotli: undefined, http3: { value: 'off', editable: false } },
    })
    const out = await run(zone)
    expect(out).toContain('ok      brotli: Cloudflare no longer has the switch')
    expect(out).toContain(
      'ok      http3: off, which Cloudflare does not let change',
    )
  })
})

describe('Cloudflare firewall', () => {
  test("blocks Exa's network on the Finder, keeps the zone's other rules, and a second run changes nothing", async () => {
    const other = {
      id: 'theirs',
      ref: 'temestudo_rule',
      description: 'not ours',
      expression: `(http.host eq "${ZONE}")`,
      action: 'block',
      enabled: true,
    }
    const zone = fakeZone({ firewall: [other] })
    await run(zone, ['--apply'])
    expect(zone.firewall()).toMatchObject([
      other,
      {
        ref: 'filmes_crawlers',
        action: 'block',
        enabled: true,
        expression: `(http.host in {"${HOST}" "${OLD_HOST}"} and ip.src in {198.15.128.0/19})`,
      },
    ])
    expect(await run(zone)).toContain(
      `ok      firewall rules: ${FIREWALL_RULES.map((r) => r.ref).join(', ')}`,
    )
  })

  test('a token that may not touch the firewall says which permission is missing, and the rest goes in', async () => {
    const zone = fakeZone({ tokenWithoutWaf: true })
    const out = await run(zone, ['--apply'])
    expect(out).toContain(
      'skip    firewall rules: the token lacks Zone WAF Edit (HTTP 403)',
    )
    expect(zone.rules()?.map((r) => r.ref)).toEqual(
      CACHE_RULES.map((r) => r.ref),
    )
  })
})

describe('Cloudflare zone and token checks', () => {
  test('refuses a zone without the Finder, and never prints the token', async () => {
    const zone = fakeZone({
      records: [
        { id: 'r1', name: ZONE, type: 'A', proxied: false, proxiable: true },
      ],
    })
    await expect(run(zone)).rejects.toThrow(`no A or AAAA record for ${HOST}`)
    const refused = fakeZone()
    const error = await runCommand({
      argv: [],
      env: { [TOKEN_VARIABLE]: 'another-token' },
      fetch: refused.fetcher,
      say: () => {},
    }).catch((e: Error) => e)
    expect(String(error)).toContain('403')
    expect(String(error)).not.toContain('another-token')
  })

  test('without the token, says where it comes from', async () => {
    await expect(
      runCommand({
        argv: [],
        env: {},
        fetch: fakeZone().fetcher,
        say: () => {},
      }),
    ).rejects.toThrow('cloudflare-wizard.sh')
  })

  test('ips prints the Nginx include the repository keeps', async () => {
    const committed = readFileSync(
      new URL('../nginx/cloudflare-ips.conf', import.meta.url),
      'utf8',
    )
    const ranges = [...committed.matchAll(/^set_real_ip_from (\S+);$/gm)].map(
      (m) => m[1],
    )
    expect(committed).toBe(realIpConf(ranges))
    const lines: string[] = []
    await runCommand({
      argv: ['ips'],
      env: {},
      fetch: (async () =>
        Response.json({
          result: {
            ipv4_cidrs: ranges.filter((r) => !r.includes(':')),
            ipv6_cidrs: ranges.filter((r) => r.includes(':')),
          },
        })) as unknown as typeof fetch,
      say: (line) => lines.push(line),
    })
    expect(`${lines.join('\n')}\n`).toBe(committed)
  })
})
