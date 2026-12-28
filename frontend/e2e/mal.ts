// MyAnimeList for `services-mal.e2e.ts` (#4199): its login and her list in memory, in the server's process, so no request leaves the
// machine. What was written there is in `mal.json` beside the fixture's copy, with any request it should not get.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MalSite } from '../../packages/engine/test/sources/mal-site.ts'

const file = join(String(process.env.DATA_REPO_PATH), '../mal.json')
const site = new MalSite()
const token = 'mal-access-e2e'
site.tokens = new Set([token])
const network = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  const { hostname } = new URL(url)
  if (hostname === 'localhost') return network(input, init)
  if (url === 'https://myanimelist.net/v1/oauth2/token')
    return Response.json({
      access_token: token,
      refresh_token: 'mal-refresh-e2e',
      expires_in: 2_415_600,
    })
  // No other source is asked again for it, as a failure would be.
  if (!hostname.endsWith('myanimelist.net'))
    return Response.json({}, { status: 404 })
  try {
    return await site.answer(url, init)
  } finally {
    const { list, forbidden } = site
    writeFileSync(file, JSON.stringify({ list: [...list], forbidden }))
  }
}
