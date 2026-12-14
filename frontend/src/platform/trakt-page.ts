// The browser's side of Trakt (#295): the `/trakt` page, its connect and
// disconnect, and whether a Pessoa's import page offers it (#269). The
// Pessoa is the logged-in account's own (#497).

import {
  TRAKT_PATH as PAGE,
  TRAKT_CONNECT as CONNECT,
  TRAKT_DISCONNECT as DISCONNECT,
} from '#/content/import-action'
import { authFromEnvironment } from './auth'
import { appEngine } from './engine'
import { peopleDirectory } from './people-directory'
import { serverEnv } from './server-env'

import { CALLBACK, Trakt, traktOptions } from './trakt'

async function browserTrakt(request: Request) {
  const options = traktOptions(serverEnv())
  if (!options) return null
  const auth = authFromEnvironment()
  if (!auth.google) return null
  const session = auth.verifiedSession(request)
  const person = session && (await auth.current(request))
  return {
    trakt: new Trakt(options),
    identity:
      person && session ? { ...person, sessionHash: session.hash } : null,
  }
}

export async function traktPage(request: Request) {
  const browser = await browserTrakt(request)
  if (!browser) return { status: 'unavailable' } as const
  if (!browser.identity) return { status: 'login' } as const
  return {
    status: browser.trakt.connected(browser.identity)
      ? 'connected'
      : 'disconnected',
    name: browser.identity.name,
  } as const
}

export async function handleTraktRequest(request: Request) {
  const { pathname } = new URL(request.url)
  if (pathname !== CONNECT && pathname !== CALLBACK && pathname !== DISCONNECT)
    return null
  const browser = await browserTrakt(request)
  return browser
    ? browser.trakt.handle(request, browser.identity)
    : new Response(null, {
        status: 303,
        headers: { Location: PAGE, 'Cache-Control': 'private, no-store' },
      })
}

/** What a Pessoa's import page needs of Trakt (#269): whether the server
 * reads Trakt at all (a client id), and whether she connected her account
 * (which only she can do, at `/trakt`). */
export async function traktLink(
  slug: string,
  variables: NodeJS.ProcessEnv = process.env,
): Promise<{ available: boolean; connected: boolean }> {
  const env = serverEnv(variables)
  if (!env.FILMES_TRAKT_CLIENT_ID) return { available: false, connected: false }
  const options = traktOptions(env)
  const identity = options && (await peopleDirectory(appEngine()).bySlug(slug))
  return {
    available: true,
    connected: Boolean(
      options && identity && new Trakt(options).connected(identity),
    ),
  }
}
