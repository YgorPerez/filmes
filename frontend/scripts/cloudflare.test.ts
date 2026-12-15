// `pnpm cloudflare` against a fake Cloudflare API: what a fresh zone needs,
// that a dry run changes nothing, that the apply reaches filmes' state and a
// second run finds nothing to do, and what it leaves alone.

import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vite-plus/test'
import {
  CACHE_RULES,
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
}

/** A zone as the owner's wizard leaves it: records imported, defaults on. */
function fakeZone(
  overrides: {
    settings?: Record<string, { value: string; editable?: boolean } | undefined>
    records?: Record_[]
    rules?: unknown[] | undefined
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
    { id: 'r7', name: ZONE, type: 'MX', proxied: false, proxiable: false },
    { id: 'r8', name: ZONE, type: 'TXT', proxied: false, proxiable: false },
  ]
  let rules = 'rules' in overrides ? overrides.rules : undefined
  const calls: string[] = []
  const reply = (status: number, result: unknown) =>
    new Response(
      JSON.stringify(
        status < 400
          ? { success: true, errors: [], result }
          : { success: false, errors: [{ code: status, message: 'nope' }] },
      ),
      { status },
    )
  type Body = { value?: string; proxied?: boolean; rules?: object[] }
  type Route = (method: string, found: RegExpMatchArray, body: Body) => Response
  const setting: Route = (method, [, id], body) => {
    const current = settings[id]
    if (!current) return reply(404, null)
    if (method === 'PATCH' && body.value) current.value = body.value
    return reply(200, { id, ...current })
  }
  const record: Route = (_, [, id], body) => {
    const found = records.find((r) => r.id === id)
    if (found) found.proxied = Boolean(body.proxied)
    return reply(200, found)
  }
  const cacheRules: Route = (method, _, body) => {
    if (method === 'PUT')
      rules = (body.rules ?? []).map((r, i) => ({
        id: `rule${i}`,
        version: '1',
        last_updated: '2026-12-06',
        ...r,
      }))
    return rules ? reply(200, { rules }) : reply(404, null)
  }
  const routes: [RegExp, Route][] = [
    [/^\/zones\?name=temestudo\.cloud$/, () => reply(200, [{ id: 'z1' }])],
    [/^\/zones\/z1\/settings\/(\w+)$/, setting],
    [/^\/zones\/z1\/dns_records\?/, () => reply(200, records)],
    [/^\/zones\/z1\/dns_records\/(\w+)$/, record],
    [
      /\/rulesets\/phases\/http_request_cache_settings\/entrypoint$/,
      cacheRules,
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
    rules: () => rules as { ref?: string; id?: string }[] | undefined,
  }
}

async function run(zone: ReturnType<typeof fakeZone>, argv: string[] = []) {
  const lines: string[] = []
  await runCommand({
    argv,
    env: { [TOKEN_VARIABLE]: TOKEN },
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
