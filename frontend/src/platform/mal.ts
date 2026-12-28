import { malService, type LiveService } from '@filmes/engine'
import {
  ConnectedService,
  engineConnection,
  serviceOptions,
  type ServiceOptions,
  type ServiceProvider,
} from './connected-service'
import type { PeopleDirectory } from './people-directory'
import { serverEnv } from './server-env'

// MyAnimeList's login (#4199): OAuth of an app with a secret (https://myanimelist.net/apiconfig/references/authorization). Its PKCE
// takes only `plain`, a renewal gives new tokens and leaves the old refresh token working until it ends, and there is no
// way to take the access back. It asks for `FILMES_MAL_ON=on` besides the keys: its agreement wants a written yes to an app like
// this one, and turning it on is the Dono's decision. Server only.

const MAL: ServiceProvider = {
  service: 'myanimelist',
  name: 'MyAnimeList',
  app: ({
    FILMES_MAL_CLIENT_ID: clientId,
    FILMES_MAL_CLIENT_SECRET: clientSecret,
    FILMES_MAL_ON: on,
  }) =>
    on !== 'on' || clientId === undefined || clientSecret === undefined
      ? null
      : { clientId, clientSecret },
  authorize: {
    url: 'https://myanimelist.net/v1/oauth2/authorize',
    pkce: 'plain',
  },
  refreshes: true,
  // "The refresh token is invalid." comes as this one.
  refusals: ['invalid_request'],
  token: (grant, { clientId, clientSecret = '', redirectUri }) => [
    'https://myanimelist.net/v1/oauth2/token',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': 'finder/1.0',
      },
      body: new URLSearchParams({
        ...grant,
        client_id: clientId,
        client_secret: clientSecret,
        ...(grant.grant_type === 'authorization_code' && {
          redirect_uri: redirectUri,
        }),
      }).toString(),
    },
  ],
}

export class MyAnimeListLogin extends ConnectedService {
  constructor(options: ServiceOptions) {
    super(MAL, options)
  }
}

export const malOptions = (env: ReturnType<typeof serverEnv>) =>
  serviceOptions(MAL, env)

/** The engine's MyAnimeList; none while it is off or without its keys. */
export function malServices(
  variables: NodeJS.ProcessEnv,
  directory: () => PeopleDirectory,
): readonly LiveService[] {
  const options = malOptions(serverEnv(variables))
  return options
    ? [
        malService(
          engineConnection(
            options.clientId,
            new MyAnimeListLogin(options),
            directory,
          ),
        ),
      ]
    : []
}
