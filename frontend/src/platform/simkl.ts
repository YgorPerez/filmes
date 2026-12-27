import { simklService, type LiveService } from '@filmes/engine'
import {
  SIMKL_CALLBACK,
  SIMKL_DISCONNECT,
  SIMKL_PATH,
} from '#/content/connected-services'
import {
  ConnectedService,
  engineConnection,
  serviceOptions,
  type ServiceOptions,
  type ServiceProvider,
} from './connected-service'
import type { PeopleDirectory } from './people-directory'
import { serverEnv } from './server-env'

// Simkl's login (#4197): OAuth V2 of an app "Server apps & services" (https://api.simkl.org/api-reference/auth-v2). The
// access lasts 7 days and renewing it ends the one before; the refresh token stays the same. Its consent page is on
// simkl.com and the rest on api.simkl.com. Server only.

const form = (body: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: {
    'content-type': 'application/x-www-form-urlencoded',
    'user-agent': 'finder/1.0',
  },
  body: new URLSearchParams(body).toString(),
})

const SIMKL: ServiceProvider = {
  service: 'simkl',
  name: 'Simkl',
  app: ({
    FILMES_SIMKL_CLIENT_ID: clientId,
    FILMES_SIMKL_CLIENT_SECRET: clientSecret,
  }) =>
    clientId === undefined || clientSecret === undefined
      ? null
      : { clientId, clientSecret },
  page: SIMKL_PATH,
  callback: SIMKL_CALLBACK,
  disconnect: SIMKL_DISCONNECT,
  authorize: {
    url: 'https://simkl.com/oauth2/authorize',
    // Without it, or with a word it does not know, she would give reading only.
    params: { scope: 'media:read media:write' },
    pkce: 'S256',
    issuer: 'https://simkl.com',
  },
  refreshes: true,
  token: (grant, { clientId, clientSecret = '', redirectUri }) => [
    'https://api.simkl.com/oauth2/token',
    form({
      ...grant,
      client_id: clientId,
      client_secret: clientSecret,
      ...(grant.grant_type === 'authorization_code' && {
        redirect_uri: redirectUri,
      }),
    }),
  ],
  revoke: (token, { clientId, clientSecret = '' }) => [
    'https://api.simkl.com/oauth2/revoke',
    form({ token, client_id: clientId, client_secret: clientSecret }),
  ],
}

export class Simkl extends ConnectedService {
  constructor(options: ServiceOptions) {
    super(SIMKL, options)
  }
}

export const simklOptions = (env: ReturnType<typeof serverEnv>) =>
  serviceOptions(SIMKL, env)

/** The engine's Simkl; none when it is off or without its keys. */
export function simklServices(
  variables: NodeJS.ProcessEnv,
  directory: () => PeopleDirectory,
): readonly LiveService[] {
  const options = simklOptions(serverEnv(variables))
  return options
    ? [
        simklService(
          engineConnection(options.clientId, new Simkl(options), directory),
        ),
      ]
    : []
}
