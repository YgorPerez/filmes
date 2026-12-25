// `pnpm cloudflare`: puts temestudo.cloud's Cloudflare zone in the state
// filmes wants (#893), through the API, with the zone-scoped token that
// `cloudflare-wizard.sh` saves in `.env.deploy`. From the repository root:
//
//   set -a; . ./.env.deploy; set +a
//   pnpm cloudflare            # what would change, and nothing changes
//   pnpm cloudflare --apply    # changes it
//   pnpm --silent cloudflare ips > frontend/nginx/cloudflare-ips.conf
//
// The state: SSL Full (strict), Always Use HTTPS, Brotli, HTTP/3 and Early
// Hints on; all 6 web hosts on temestudo.cloud (`temestudo.cloud`,
// `www.temestudo.cloud`, `finder.temestudo.cloud`, `cinema.temestudo.cloud`,
// `saude.temestudo.cloud`, `stats.temestudo.cloud`) proxied (orange) and
// email records (`rsend.temestudo.cloud`, MX, TXT) DNS-only (grey); and two
// cache rules: the Finder's hashed files and font faces cached as the
// origin says (`immutable`, `../nginx/filmes.conf`), and everything else
// (the pages, which carry a Pessoa's data, and every answer of
// `cinema.temestudo.cloud`, the old name that only redirects to the Finder,
// #1807) never cached. Each step reads
// first and changes only what differs, so a second run changes nothing.
// Other cache rules in the zone stay as they are.
//
// A firewall rule blocks the crawlers that load the server and send it no
// visitor (`BLOCKED_NETWORKS`), before a request reaches the VPS. It needs the
// token's Zone WAF Edit permission; without it the run says so and does the
// rest. The zone's other firewall rules stay as they are.
//
// Email Routing (#2592): `privacidade@temestudo.cloud`, the address the
// privacy policy and the terms publish, forwards to the Owner's mailbox,
// which `.env.deploy` gives in PRIVACY_FORWARD_TO and the output never
// prints. Email Routing takes the root's MX, so another MX on the root is
// removed; an SPF on the root stops the run, to be merged by hand. Records on
// subdomains (`rsend.temestudo.cloud`, Resend's) stay as they are, and so do
// the zone's other routing rules. Cloudflare e-mails the mailbox a link to
// confirm it, which `cloudflare-email-wizard.sh` walks the Owner through, and
// forwards only to a confirmed mailbox: the rule goes in on the first run after.
//
// `ips` prints `../nginx/cloudflare-ips.conf` from Cloudflare's published
// ranges, without the token.
//
// The output never prints the token. Runs on plain `node`, which reads
// TypeScript by itself: only syntax it strips.

import { parseArgs } from 'node:util'
import { APP } from './deploy-plan.ts'

const API = 'https://api.cloudflare.com/client/v4'
export const ZONE = 'temestudo.cloud'
/** The Finder, the deploy's own name for the app. */
export const HOST: string = APP.host
/** The name before the Finder, which only redirects to it (#1807). */
export const OLD_HOST: string = APP.oldHost
/** The web hosts on `temestudo.cloud` that stay proxied (orange); email
 * records (`rsend.temestudo.cloud`, MX, TXT) stay DNS-only (grey). */
export const PROXIED_HOSTS: ReadonlySet<string> = new Set([
  ZONE,
  `www.${ZONE}`,
  HOST,
  OLD_HOST,
  `saude.${ZONE}`,
  `stats.${ZONE}`,
])
export const TOKEN_VARIABLE = 'CLOUDFLARE_API_TOKEN'
/** The Owner's mailbox, private: never in the repository nor the output. */
export const FORWARD_VARIABLE = 'PRIVACY_FORWARD_TO'
/** The data-subject and takedown address the legal pages publish. */
const PRIVACY_ADDRESS = `privacidade@${ZONE}`

const USAGE = `Usage: ${TOKEN_VARIABLE}=… pnpm cloudflare [--apply] | pnpm cloudflare ips`

/** The zone settings and the value each must have. */
export const SETTINGS = [
  ['ssl', 'strict'],
  ['always_use_https', 'on'],
  ['brotli', 'on'],
  ['http3', 'on'],
  ['early_hints', 'on'],
] as const

const STATIC_PATHS =
  '(starts_with(http.request.uri.path, "/assets/") or (starts_with(http.request.uri.path, "/fonts/") and ends_with(http.request.uri.path, ".woff2")))'

type ZoneRule = {
  ref: string
  description: string
  expression: string
  action: 'set_cache_settings' | 'block'
  action_parameters?: Record<string, unknown>
  enabled: boolean
}

/** filmes' cache rules, known by their `ref`. The two expressions never
 * both match a request, so their order does not matter. */
export const CACHE_RULES: ZoneRule[] = [
  {
    ref: 'filmes_static',
    description: 'filmes: hashed assets and font faces, as the origin says',
    expression: `(http.host eq "${HOST}" and ${STATIC_PATHS})`,
    action: 'set_cache_settings',
    action_parameters: {
      cache: true,
      edge_ttl: { mode: 'respect_origin' },
      browser_ttl: { mode: 'respect_origin' },
    },
    enabled: true,
  },
  {
    ref: 'filmes_no_cache',
    description:
      'filmes: pages, everything else and the old name, never cached',
    expression: `(http.host eq "${OLD_HOST}") or (http.host eq "${HOST}" and not ${STATIC_PATHS})`,
    action: 'set_cache_settings',
    action_parameters: { cache: false },
    enabled: true,
  },
]

/** Networks refused at the edge, each registered whole to one crawler: Exa
 * Labs (ARIN NET-198-15-128-0-19), whose crawler made three of every four
 * requests of 2026-12-25 from a browser that gives no crawler's name. */
const BLOCKED_NETWORKS = ['198.15.128.0/19']

/** filmes' firewall rules, known by their `ref`. */
export const FIREWALL_RULES: ZoneRule[] = [
  {
    ref: 'filmes_crawlers',
    description: 'filmes: crawlers that load the server (Exa Labs)',
    expression: `(http.host in {"${HOST}" "${OLD_HOST}"} and ip.src in {${BLOCKED_NETWORKS.join(' ')}})`,
    action: 'block',
    enabled: true,
  },
]

/** The rules filmes keeps in one phase of the zone's rulesets. */
type RuleSet = { label: string; phase: string; rules: ZoneRule[] }

const CACHE: RuleSet = {
  label: 'cache rules',
  phase: 'rulesets/phases/http_request_cache_settings/entrypoint',
  rules: CACHE_RULES,
}

const FIREWALL: RuleSet = {
  label: 'firewall rules',
  phase: 'rulesets/phases/http_request_firewall_custom/entrypoint',
  rules: FIREWALL_RULES,
}

class CloudflareError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Api = (method: string, path: string, body?: unknown) => Promise<unknown>

/** The API with the token, unwrapping Cloudflare's `{ success, result }`. */
function cloudflareApi(token: string, fetcher: typeof fetch): Api {
  return async (method, path, body) => {
    const response = await fetcher(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const answer = (await response.json().catch(() => ({}))) as {
      success?: boolean
      result?: unknown
      errors?: { code?: number; message?: string }[]
    }
    if (!response.ok || answer.success === false) {
      const why =
        (answer.errors ?? [])
          .map((e) => `${e.code}: ${e.message}`)
          .join('; ') || `HTTP ${response.status}`
      throw new CloudflareError(response.status, `${method} ${path}: ${why}`)
    }
    return answer.result
  }
}

type Change = { what: string; apply: () => Promise<unknown> }
type Plan = { ok: string[]; skipped: string[]; changes: Change[] }

type Setting = { value: unknown; editable?: boolean }
type DnsRecord = {
  id: string
  name: string
  type: string
  proxied?: boolean
  proxiable?: boolean
  content?: string
}
type Rule = Partial<ZoneRule> & { id?: string }

type Zone = { id: string; account?: { id?: string } }

async function findZone(api: Api) {
  const zones = (await api('GET', `/zones?name=${ZONE}`)) as Zone[]
  const [zone] = zones
  if (!zone)
    throw new Error(
      `The token does not see the zone ${ZONE}: it needs Zone Read on it.`,
    )
  return zone
}

/** A setting as the zone has it; null when Cloudflare no longer has its
 * switch. */
async function readSetting(api: Api, zone: string, id: string) {
  try {
    return (await api('GET', `/zones/${zone}/settings/${id}`)) as Setting
  } catch (error) {
    // Cloudflare compresses with Brotli on its own and may no longer
    // expose the switch.
    if (
      id === 'brotli' &&
      error instanceof CloudflareError &&
      error.status === 404
    )
      return null
    throw error
  }
}

async function settingsPlan(api: Api, zone: string, plan: Plan) {
  const read = await Promise.all(
    SETTINGS.map(([id]) => readSetting(api, zone, id)),
  )
  SETTINGS.forEach(([id, value], i) => {
    const current = read[i]
    if (!current)
      plan.ok.push('brotli: Cloudflare no longer has the switch (always on)')
    else if (current.value === value) plan.ok.push(`${id}: ${value}`)
    else if (current.editable === false)
      plan.ok.push(
        `${id}: ${String(current.value)}, which Cloudflare does not let change`,
      )
    else
      plan.changes.push({
        what: `${id}: ${String(current.value)} → ${value}`,
        apply: () => api('PATCH', `/zones/${zone}/settings/${id}`, { value }),
      })
  })
}

async function dnsPlan(
  api: Api,
  zone: string,
  plan: Plan,
  records: DnsRecord[],
) {
  if (
    !records.some(
      (r) => r.name === HOST && (r.type === 'A' || r.type === 'AAAA'),
    )
  )
    throw new Error(
      `The zone has no A or AAAA record for ${HOST}: run cloudflare-wizard.sh, whose DNS stage adds it.`,
    )
  for (const record of records) {
    if (!record.proxiable) continue
    const proxied = PROXIED_HOSTS.has(record.name)
    const label = `${record.type} ${record.name}`
    if (Boolean(record.proxied) === proxied)
      plan.ok.push(`${label}: ${proxied ? 'proxied' : 'DNS only'}`)
    else
      plan.changes.push({
        what: `${label}: ${proxied ? 'DNS only → proxied' : 'proxied → DNS only'}`,
        apply: () =>
          api('PATCH', `/zones/${zone}/dns_records/${record.id}`, { proxied }),
      })
  }
}

/** What a rule is, without the fields Cloudflare adds. */
const shape = (rule: Rule) => ({
  ref: rule.ref,
  description: rule.description,
  expression: rule.expression,
  action: rule.action,
  action_parameters: rule.action_parameters,
  enabled: rule.enabled,
})

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((k) =>
    same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  )
}

async function rulesPlan(
  api: Api,
  zone: string,
  plan: Plan,
  { label, phase, rules: wanted }: RuleSet,
) {
  const refs = wanted.map((r) => r.ref)
  const own = new Set(refs)
  let rules: Rule[] = []
  try {
    const ruleset = (await api('GET', `/zones/${zone}/${phase}`)) as {
      rules?: Rule[]
    }
    rules = ruleset.rules ?? []
  } catch (error) {
    if (!(error instanceof CloudflareError && error.status === 404)) throw error
  }
  const others = rules.filter((r) => !own.has(r.ref ?? ''))
  const ours = rules.filter((r) => own.has(r.ref ?? '')).map(shape)
  if (same(ours, wanted.map(shape))) {
    plan.ok.push(`${label}: ${refs.join(', ')}`)
    return
  }
  plan.changes.push({
    what: `${label}: ${refs.join(', ')} (keeps ${others.length} other rule(s))`,
    apply: () =>
      api('PUT', `/zones/${zone}/${phase}`, {
        rules: [...others.map((r) => ({ id: r.id, ...shape(r) })), ...wanted],
      }),
  })
}

/** The firewall rules, left for later when the token may not touch them. */
async function firewallPlan(api: Api, zone: string, plan: Plan) {
  try {
    await rulesPlan(api, zone, plan, FIREWALL)
  } catch (error) {
    if (!(error instanceof CloudflareError && error.status === 403)) throw error
    plan.skipped.push(
      `${FIREWALL.label}: the token lacks Zone WAF Edit (HTTP 403), so add it to the token at dash.cloudflare.com/profile/api-tokens`,
    )
  }
}

type EmailRule = {
  id?: string
  matchers?: { field?: string; value?: string }[]
  actions?: unknown
  enabled?: boolean
}

const CLOUDFLARE_MX = /\.mx\.cloudflare\.net\.?$/

/** The rule that forwards the privacy address to the mailbox. */
const privacyRule = (mailbox: string) => ({
  name: 'filmes: privacy address',
  matchers: [{ type: 'literal', field: 'to', value: PRIVACY_ADDRESS }],
  actions: [{ type: 'forward', value: [mailbox] }],
  enabled: true,
})

const isPrivacyRule = (rule: EmailRule) =>
  (rule.matchers ?? []).some(
    (m) => m.field === 'to' && m.value?.toLowerCase() === PRIVACY_ADDRESS,
  )

/** Email Routing on: another MX on the root goes, Cloudflare adds its own. */
async function routingPlan(
  api: Api,
  zone: string,
  plan: Plan,
  records: DnsRecord[],
) {
  const routing = (await api('GET', `/zones/${zone}/email/routing`)) as {
    enabled?: boolean
    status?: string
  }
  if (routing.enabled && routing.status === 'ready') {
    plan.ok.push('email routing: on')
    return
  }
  const root = records.filter((r) => r.name === ZONE)
  if (root.some((r) => r.type === 'TXT' && /^"?v=spf1/.test(r.content ?? '')))
    throw new Error(
      `There is an SPF record on ${ZONE}, and Email Routing adds its own: merge \`include:_spf.mx.cloudflare.net\` into it by hand first.`,
    )
  for (const mx of root.filter(
    (r) => r.type === 'MX' && !CLOUDFLARE_MX.test(r.content ?? ''),
  ))
    plan.changes.push({
      what: `MX ${ZONE} ${mx.content}: remove, Email Routing takes the root MX`,
      apply: () => api('DELETE', `/zones/${zone}/dns_records/${mx.id}`),
    })
  plan.changes.push({
    what: 'email routing: enable',
    // The root takes no `name`: Cloudflare refuses its own name with 2007,
    // "must be a subdomain" (#2592).
    apply: () => api('POST', `/zones/${zone}/email/routing/dns`, {}),
  })
}

/** The mailbox as a destination of the account, which Cloudflare has the
 * Owner confirm by e-mail; whether it is confirmed. */
async function destinationPlan(
  api: Api,
  zone: Zone,
  plan: Plan,
  mailbox: string,
) {
  const account = zone.account?.id
  if (!account) throw new Error(`Cloudflare gave no account for ${ZONE}.`)
  const path = `/accounts/${account}/email/routing/addresses`
  const addresses = (await api('GET', `${path}?per_page=50`)) as {
    email?: string
    verified?: string | null
  }[]
  const found = addresses.find(
    (a) => a.email?.toLowerCase() === mailbox.toLowerCase(),
  )
  const label = `email destination ${FORWARD_VARIABLE}`
  if (!found)
    plan.changes.push({
      what: `${label}: add, Cloudflare e-mails it a link to confirm`,
      apply: () => api('POST', path, { email: mailbox }),
    })
  else if (found.verified) plan.ok.push(`${label}: confirmed`)
  else
    plan.ok.push(
      `${label}: waiting for the Owner to confirm Cloudflare's e-mail (cloudflare-email-wizard.sh)`,
    )
  return Boolean(found?.verified)
}

/** The privacy rule; the zone's other rules stay as they are. Cloudflare
 * refuses a rule to an unconfirmed destination (2054), so until the Owner
 * confirms it the rule waits, and a later run adds it (#2592). */
async function rulePlan(
  api: Api,
  zone: string,
  plan: Plan,
  mailbox: string,
  confirmed: boolean,
) {
  const path = `/zones/${zone}/email/routing/rules`
  const rules = (await api('GET', `${path}?per_page=50`)) as EmailRule[]
  const current = rules.find(isPrivacyRule)
  const { name: _, ...wanted } = privacyRule(mailbox)
  const label = `email rule ${PRIVACY_ADDRESS} → ${FORWARD_VARIABLE}`
  const matches =
    current &&
    same(
      {
        matchers: current.matchers,
        actions: current.actions,
        enabled: current.enabled,
      },
      wanted,
    )
  if (matches) plan.ok.push(label)
  else if (!confirmed)
    plan.skipped.push(`${label}: waiting for the destination to be confirmed`)
  else if (!current)
    plan.changes.push({
      what: `${label}: add`,
      apply: () => api('POST', path, privacyRule(mailbox)),
    })
  else
    plan.changes.push({
      what: `${label}: change`,
      apply: () => api('PUT', `${path}/${current.id}`, privacyRule(mailbox)),
    })
}

/** What differs from filmes' state, each with the call that fixes it. */
async function zonePlan(api: Api, mailbox: string | undefined) {
  const zone = await findZone(api)
  const plan: Plan = { ok: [], skipped: [], changes: [] }
  const records = (await api(
    'GET',
    `/zones/${zone.id}/dns_records?per_page=5000`,
  )) as DnsRecord[]
  await settingsPlan(api, zone.id, plan)
  await dnsPlan(api, zone.id, plan, records)
  await rulesPlan(api, zone.id, plan, CACHE)
  await firewallPlan(api, zone.id, plan)
  if (!mailbox) {
    plan.skipped.push(
      `email routing: ${FORWARD_VARIABLE} is not set (cloudflare-email-wizard.sh)`,
    )
    return plan
  }
  await routingPlan(api, zone.id, plan, records)
  const confirmed = await destinationPlan(api, zone, plan, mailbox)
  await rulePlan(api, zone.id, plan, mailbox, confirmed)
  return plan
}

/** `../nginx/cloudflare-ips.conf` for Cloudflare's ranges. */
export function realIpConf(ranges: string[]): string {
  return [
    "# Cloudflare in front of finder.temestudo.cloud (#893): the visitor's",
    "# address instead of Cloudflare's. The deploy installs this file at",
    '# `/etc/nginx/filmes/cloudflare-ips.conf`, and every `server` block of',
    "# `filmes.conf` includes it, so temestudo's and saude's vhosts, which are not",
    '# behind Cloudflare, keep the address as it is.',
    '#',
    "# Only a connection from one of Cloudflare's ranges has its",
    '# `CF-Connecting-IP` read; anyone else who sends the header keeps the',
    '# address of the connection. `$remote_addr` then is the visitor, and the',
    '# access_log and the `X-Forwarded-For` that Nginx appends for the app',
    '# (`$proxy_add_x_forwarded_for`, whose last address the per-IP limits read)',
    '# carry it. Before the nameservers move, no connection comes from these',
    '# ranges and nothing changes.',
    '#',
    "# The ranges are Cloudflare's published list",
    '# (https://api.cloudflare.com/client/v4/ips), which changes rarely. To',
    '# refresh, `pnpm --silent cloudflare ips > frontend/nginx/cloudflare-ips.conf`',
    '# writes this file again from that list (`../scripts/cloudflare.ts`), and',
    '# `nginx.test.ts` checks its format.',
    '',
    ...ranges.map((range) => `set_real_ip_from ${range};`),
    '',
    'real_ip_header CF-Connecting-IP;',
    '',
  ].join('\n')
}

type Io = {
  argv: string[]
  env: NodeJS.ProcessEnv
  fetch: typeof fetch
  say: (line: string) => void
}

export async function runCommand({ argv, env, fetch: fetcher, say }: Io) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { apply: { type: 'boolean', default: false } },
    allowPositionals: true,
  })
  if (positionals[0] === 'ips') {
    const answer = (await fetcher(`${API}/ips`).then((r) => r.json())) as {
      result?: { ipv4_cidrs?: string[]; ipv6_cidrs?: string[] }
    }
    const ranges = [
      ...(answer.result?.ipv4_cidrs ?? []),
      ...(answer.result?.ipv6_cidrs ?? []),
    ]
    if (!ranges.length) throw new Error('Cloudflare answered no ranges.')
    say(realIpConf(ranges).trimEnd())
    return
  }
  if (positionals.length) throw new Error(USAGE)
  const token = env[TOKEN_VARIABLE]
  if (!token)
    throw new Error(
      `${TOKEN_VARIABLE} is missing: run frontend/scripts/cloudflare-wizard.sh, then \`set -a; . ./.env.deploy; set +a\`.\n${USAGE}`,
    )
  const mailbox = env[FORWARD_VARIABLE]?.trim() || undefined
  try {
    await planAndApply(
      cloudflareApi(token, fetcher),
      mailbox,
      values.apply,
      say,
    )
  } catch (error) {
    if (!(error instanceof Error)) throw error
    const hint =
      error instanceof CloudflareError &&
      error.status === 403 &&
      error.message.includes('/email/routing')
        ? "\nThe token lacks Email Routing's permissions: run frontend/scripts/cloudflare-email-wizard.sh."
        : ''
    // Cloudflare may echo the mailbox in an error: the output never has it.
    const message = mailbox
      ? error.message.replaceAll(mailbox, `$${FORWARD_VARIABLE}`)
      : error.message
    if (!hint && message === error.message) throw error
    throw new Error(message + hint)
  }
}

async function planAndApply(
  api: Api,
  mailbox: string | undefined,
  apply: boolean | undefined,
  say: (line: string) => void,
) {
  const plan = await zonePlan(api, mailbox)
  for (const line of plan.ok) say(`  ok      ${line}`)
  for (const line of plan.skipped) say(`  skip    ${line}`)
  for (const change of plan.changes)
    say(`  ${apply ? 'change ' : 'would  '} ${change.what}`)
  if (!plan.changes.length) {
    say(`${ZONE}: nothing to change.`)
    return
  }
  if (!apply) {
    say(
      `Dry run: nothing changed. \`pnpm cloudflare --apply\` makes the ${plan.changes.length} change(s).`,
    )
    return
  }
  // One change after the other, in the plan's order.
  await plan.changes.reduce<Promise<unknown>>(
    (done, change) => done.then(change.apply),
    Promise.resolve(),
  )
  say(`${ZONE}: ${plan.changes.length} change(s) made.`)
}

if (import.meta.main) {
  try {
    await runCommand({
      argv: process.argv.slice(2),
      env: process.env,
      fetch,
      say: (line) => console.log(line),
    })
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
