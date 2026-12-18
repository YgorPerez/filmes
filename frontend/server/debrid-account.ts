// The Casa's debrid account, as its service answers now (#2134, map #2129):
// each service's documented user endpoint, asked with the Casa's key, gives
// the account and when its premium ends. A key the service refuses is
// refused; any other failure throws, and the caller reads it as
// unavailable. The check before the key is kept and the Casa's live status
// both call it. `FILMES_DEBRID_URL` puts every service under one address
// (`<url><service>/`), for the e2e's fake server.
import type {
  DebridAccount,
  DebridService,
  ServiceStatus,
} from '@filmes/finder/administration'

type Body = Record<string, unknown>
type Read = (body: Body) => ServiceStatus<Omit<DebridAccount, 'service'>>

const record = (v: unknown): v is Body =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The value at `path` inside nested objects; undefined when one is missing. */
const at = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((v, key) => (record(v) ? v[key] : undefined), value)

/** The day of Unix seconds or of an ISO time; null for none. */
function dayOf(value: unknown): string | null {
  const time = new Date(
    typeof value === 'number' ? value * 1000 : String(value),
  )
  return value && !Number.isNaN(time.getTime())
    ? time.toISOString().slice(0, 10)
    : null
}

const REFUSED = { state: 'refused' } as const
/** An account the service opened; its premium ends on `until` when it has
 * one. */
const active = (account: unknown, premium: boolean, until: unknown) =>
  ({
    state: 'active',
    detail: {
      account:
        typeof account === 'string' || typeof account === 'number'
          ? String(account)
          : '',
      premiumUntil: premium ? dayOf(until) : null,
    },
  }) as const
function answered(ok: boolean, service: string) {
  if (!ok) throw new Error(service + ' user')
}

/** Where each service answers for its user, and how to read the answer;
 * a 401 or 403 from any of them is a refusal. */
const SERVICES: Record<
  DebridService,
  { base: string; path: string; read: Read }
> = {
  // https://api.real-debrid.com/#api_method_index_user
  'real-debrid': {
    base: 'https://api.real-debrid.com/rest/1.0/',
    path: 'user',
    read: (body) =>
      active(body.username, body.type === 'premium', body.expiration),
  },
  // https://api-docs.torbox.app (User > Get User Data)
  torbox: {
    base: 'https://api.torbox.app/v1/api/',
    path: 'user/me',
    read: (body) => {
      if (body.error === 'BAD_TOKEN' || body.error === 'AUTH_ERROR')
        return REFUSED
      answered(body.success === true, 'torbox')
      const user = at(body, 'data')
      return active(
        at(user, 'email'),
        Number(at(user, 'plan')) > 0,
        at(user, 'premium_expires_at'),
      )
    },
  },
  // https://docs.alldebrid.com/#user
  alldebrid: {
    base: 'https://api.alldebrid.com/v4/',
    path: 'user?agent=filmes',
    read: (body) => {
      if (String(at(body, 'error', 'code')).startsWith('AUTH_')) return REFUSED
      const user = at(body, 'data', 'user')
      answered(record(user), 'alldebrid')
      return active(
        at(user, 'username'),
        at(user, 'isPremium') === true,
        at(user, 'premiumUntil'),
      )
    },
  },
  // https://app.swaggerhub.com/apis-docs/premiumize.me/api (account/info)
  premiumize: {
    base: 'https://www.premiumize.me/api/',
    path: 'account/info',
    read: (body) => {
      if (body.status === 'error') return REFUSED
      answered(body.status === 'success', 'premiumize')
      return active(body.customer_id, true, body.premium_until)
    },
  },
}

function baseOf(service: DebridService) {
  const fake = process.env.FILMES_DEBRID_URL
  return fake ? `${fake}${service}/` : SERVICES[service].base
}

/** Whether the service takes the key, and the account it opens. */
export async function debridStatus(
  service: DebridService,
  key: string,
  signal: AbortSignal,
): Promise<ServiceStatus<DebridAccount>> {
  const { path, read } = SERVICES[service]
  const reply = await fetch(baseOf(service) + path, {
    signal,
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key },
  })
  if (reply.status === 401 || reply.status === 403) return REFUSED
  // Any other failure says nothing about the key.
  answered(reply.ok, service)
  const body: unknown = await reply.json()
  const status = read(record(body) ? body : {})
  return status.state === 'active'
    ? { state: 'active', detail: { service, ...status.detail } }
    : status
}
