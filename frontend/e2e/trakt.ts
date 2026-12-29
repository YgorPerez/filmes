// Trakt for `services.e2e.ts` (#4196): its login and its API in memory, in the server's process, so no request leaves the machine.
// Her plays are in `trakt.json` beside the fixture's copy, where the test reads and changes them.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TraktSite,
  type TraktPlay,
} from '../../packages/engine/test/sources/trakt-site.ts'

const file = join(String(process.env.DATA_REPO_PATH), '../trakt.json')
const site = new TraktSite()
const network = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  const { hostname, pathname } = new URL(url)
  if (hostname === 'localhost') return network(input, init)
  if (!hostname.endsWith('.trakt.tv'))
    // No other source is asked again for it, as a failure would be.
    return Response.json({}, { status: 404 })
  if (pathname === '/oauth/token')
    return Response.json({
      access_token: randomUUID(),
      refresh_token: randomUUID(),
      expires_in: 604_800,
    })
  if (pathname === '/oauth/revoke') return Response.json({})
  if (existsSync(file))
    site.plays = JSON.parse(readFileSync(file, 'utf8')) as TraktPlay[]
  const answer = await site.fetch(input, init)
  if (init?.method === 'POST') writeFileSync(file, JSON.stringify(site.plays))
  return answer
}
