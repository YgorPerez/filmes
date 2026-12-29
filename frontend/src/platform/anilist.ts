import { aniListService, type LiveService } from '@filmes/engine'
import {
  ConnectedService,
  engineConnection,
  serviceOptions,
  type ServiceOptions,
  type ServiceProvider,
} from './connected-service'
import type { PeopleDirectory } from './people-directory'
import { serverEnv } from './server-env'

// AniList's login (#4198): OAuth of an app with a secret (https://docs.anilist.co/guide/auth/authorization-code). It has no PKCE,
// no scopes, no renewal and no way to take the access back: that lasts a year, and she may remove the app in her settings
// there. Server only.

/** "Access tokens are long-lived, they will remain valid for 1 year". */
const YEAR_MS = 365 * 86_400_000

/** When a token ends, by its own word: it is a JWT. Null when it is not one. */
function endIn(access: string) {
  try {
    const body: unknown = JSON.parse(
      Buffer.from(access.split('.')[1] ?? '', 'base64url').toString('utf8'),
    )
    const exp =
      body && typeof body === 'object' ? (body as { exp?: unknown }).exp : null
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null
  } catch {
    // Another kind of token: the documented year stands for it.
    return null
  }
}

const ANILIST: ServiceProvider = {
  service: 'anilist',
  name: 'AniList',
  app: ({
    FILMES_ANILIST_CLIENT_ID: clientId,
    FILMES_ANILIST_CLIENT_SECRET: clientSecret,
  }) =>
    clientId === undefined || clientSecret === undefined
      ? null
      : { clientId, clientSecret },
  authorize: { url: 'https://anilist.co/api/v2/oauth/authorize', pkce: null },
  refreshes: false,
  endOf: (access, now) => {
    const end = endIn(access)
    return end !== null && end > now ? end : now + YEAR_MS
  },
  token: (grant, { clientId, clientSecret, redirectUri }) => [
    'https://anilist.co/api/v2/oauth/token',
    {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'user-agent': 'finder/1.0',
      },
      body: JSON.stringify({
        ...grant,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
    },
  ],
}

export class AniListLogin extends ConnectedService {
  constructor(options: ServiceOptions) {
    super(ANILIST, options)
  }
}

export const aniListOptions = (env: ReturnType<typeof serverEnv>) =>
  serviceOptions(ANILIST, env)

/** The engine's AniList; none when it is off or without its keys. */
export function aniListServices(
  variables: NodeJS.ProcessEnv,
  directory: () => PeopleDirectory,
): readonly LiveService[] {
  const options = aniListOptions(serverEnv(variables))
  return options
    ? [
        aniListService(
          engineConnection(
            options.clientId,
            new AniListLogin(options),
            directory,
          ),
        ),
      ]
    : []
}
