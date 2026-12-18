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

type Reply = { status: number; body: Record<string, unknown> }
type Read = (reply: Reply) => ServiceStatus<Omit<DebridAccount, 'service'>>

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The day of an ISO time or of Unix seconds; null for none. */
function dayOf(value: unknown): string | null {
  const time =
    typeof value === 'number' && value > 0
      ? new Date(value * 1000)
      : typeof value === 'string' && value
        ? new Date(value)
        : null
  return time && !Number.isNaN(time.getTime())
    ? time.toISOString().slice(0, 10)
    : null
}

const refusedBy = (status: number) => status === 401 || status === 403
const REFUSED = { state: 'refused' } as const
const active = (account: unknown, premiumUntil: string | null) =>
  ({
    state: 'active',
    detail: { account: String(account ?? ''), premiumUntil },
  }) as const

/** Where each service answers for its user, and how to read the answer. */
const SERVICES: Record<
  DebridService,
  { base: string; path: string; read: Read }
> = {
  // https://api.real-debrid.com/#api_method_index_user
  'real-debrid': {
    base: 'https://api.real-debrid.com/rest/1.0/',
    path: 'user',
    read: ({ status, body }) => {
      if (refusedBy(status)) return REFUSED
      return active(
        body.username,
        body.type === 'premium' ? dayOf(body.expiration) : null,
      )
    },
  },
  // https://api-docs.torbox.app (User > Get User Data)
  torbox: {
    base: 'https://api.torbox.app/v1/api/',
    path: 'user/me',
    read: ({ status, body }) => {
      if (
        refusedBy(status) ||
        body.error === 'BAD_TOKEN' ||
        body.error === 'AUTH_ERROR'
      )
        return REFUSED
      const user = record(body.data) ? body.data : {}
      if (body.success !== true) throw new Error('torbox user')
      return active(
        user.email,
        Number(user.plan) > 0 ? dayOf(user.premium_expires_at) : null,
      )
    },
  },
  // https://docs.alldebrid.com/#user
  alldebrid: {
    base: 'https://api.alldebrid.com/v4/',
    path: 'user?agent=filmes',
    read: ({ status, body }) => {
      const error = record(body.error) ? body.error : {}
      if (
        refusedBy(status) ||
        (typeof error.code === 'string' && error.code.startsWith('AUTH_'))
      )
        return REFUSED
      const data = record(body.data) ? body.data : {}
      const user = record(data.user) ? data.user : null
      if (body.status !== 'success' || user === null)
        throw new Error('alldebrid user')
      return active(
        user.username,
        user.isPremium === true ? dayOf(user.premiumUntil) : null,
      )
    },
  },
  // https://app.swaggerhub.com/apis-docs/premiumize.me/api (account/info)
  premiumize: {
    base: 'https://www.premiumize.me/api/',
    path: 'account/info',
    read: ({ status, body }) => {
      if (refusedBy(status) || body.status === 'error') return REFUSED
      if (body.status !== 'success') throw new Error('premiumize account')
      return active(body.customer_id, dayOf(body.premium_until))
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
  // A 5xx says nothing about the key; a refusal may come with any body.
  if (reply.status >= 500) throw new Error(service + ' ' + reply.status)
  const body: unknown = await reply.json().catch(() => ({}))
  const status = read({ status: reply.status, body: record(body) ? body : {} })
  if (status.state !== 'active') return status
  if (!reply.ok) throw new Error(service + ' ' + reply.status)
  return { state: 'active', detail: { service, ...status.detail } }
}
