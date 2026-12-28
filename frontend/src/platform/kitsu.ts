import { kitsuService, type LiveService } from '@filmes/engine'
import {
  ConnectedService,
  engineConnection,
  serviceOptions,
  type ServiceOptions,
  type ServiceProvider,
} from './connected-service'
import type { PeopleDirectory } from './people-directory'
import { serverEnv } from './server-env'

// Kitsu's login (#4200): it has no page that asks for her yes, only the password grant, and gives no app to anyone, so the
// Finder has no key there. The access lasts 30 days, and each renewal ends both tokens of before. Server only.

// `kitsu.io`, Kitsu's other address: since 2026-12-28 Cloudflare challenges the logins and the writes a server sends to
// `kitsu.app` (#5145).
const AUTH = 'https://kitsu.io/api/oauth'

const form = (body: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: {
    'content-type': 'application/x-www-form-urlencoded',
    'user-agent': 'finder/1.0',
  },
  body: new URLSearchParams(body).toString(),
})

const KITSU: ServiceProvider = {
  service: 'kitsu',
  name: 'Kitsu',
  app: () => ({ clientId: '' }),
  authorize: 'password',
  refreshes: true,
  token: (grant) => [`${AUTH}/token`, form(grant)],
  revoke: (token) => [`${AUTH}/revoke`, form({ token })],
}

export class Kitsu extends ConnectedService {
  constructor(options: ServiceOptions) {
    super(KITSU, options)
  }
}

export const kitsuOptions = (env: ReturnType<typeof serverEnv>) =>
  serviceOptions(KITSU, env)

/** The engine's Kitsu; none when it is off or without the key of the tokens. */
export function kitsuServices(
  variables: NodeJS.ProcessEnv,
  directory: () => PeopleDirectory,
): readonly LiveService[] {
  const options = kitsuOptions(serverEnv(variables))
  return options
    ? [
        kitsuService(
          engineConnection(options.clientId, new Kitsu(options), directory),
        ),
      ]
    : []
}
