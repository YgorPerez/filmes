import type { TraktConnection } from '@filmes/engine'
import { TRAKT_DISCONNECT, TRAKT_PATH } from '#/content/gallery-search'
import {
  ConnectedService,
  engineConnection,
  serviceOff,
  serviceOptions,
  type ServiceOptions,
  type ServiceProvider,
} from './connected-service'
import type { PeopleDirectory } from './people-directory'
import { serverEnv } from './server-env'

export const CALLBACK = '/trakt/retorno'

const post = (body: Record<string, string>): RequestInit => ({
  method: 'POST',
  // Trakt's Cloudflare answers 403 to fetch's default `node` User-Agent; the
  // engine's Trakt calls send the same `filmes`.
  headers: { 'content-type': 'application/json', 'user-agent': 'filmes' },
  body: JSON.stringify(body),
})

/** Trakt (#295): a public client, with PKCE and no secret. */
const TRAKT: ServiceProvider = {
  service: 'trakt',
  name: 'Trakt',
  app: ({ FILMES_TRAKT_CLIENT_ID: clientId }) =>
    clientId === undefined ? null : { clientId },
  page: TRAKT_PATH,
  callback: CALLBACK,
  disconnect: TRAKT_DISCONNECT,
  authorize: {
    url: 'https://auth.trakt.tv/oauth/authorize',
    params: { prompt: 'login' },
    pkce: 'S256',
  },
  refreshes: true,
  // She said yes to the films of a Sessão and what she says in the Finder,
  // which go on their own (`TRAKT_SCREEN`), not to her whole history.
  sendsAll: false,
  token: (grant, { clientId, redirectUri }) => [
    'https://auth.trakt.tv/oauth/token',
    post({ ...grant, client_id: clientId, redirect_uri: redirectUri }),
  ],
  revoke: (token, { clientId }) => [
    'https://api.trakt.tv/oauth/revoke',
    post({ token, client_id: clientId }),
  ],
}

export class Trakt extends ConnectedService {
  constructor(options: ServiceOptions) {
    super(TRAKT, options)
  }
}

export const traktOptions = (env: ReturnType<typeof serverEnv>) =>
  serviceOptions(TRAKT, env)

/** The engine's Trakt (#269): the client id, and each Pessoa's token by her
 * slug. Off, the engine has none, not even to read a public profile. */
export function traktConnection(
  variables: NodeJS.ProcessEnv,
  directory: () => PeopleDirectory,
): TraktConnection | undefined {
  const env = serverEnv(variables)
  if (serviceOff('trakt', env)) return undefined
  const options = traktOptions(env)
  if (options)
    return engineConnection(options.clientId, new Trakt(options), directory)
  // The client id alone reads public profiles by username (#269).
  return env.FILMES_TRAKT_CLIENT_ID
    ? { clientId: env.FILMES_TRAKT_CLIENT_ID, accessToken: async () => null }
    : undefined
}
