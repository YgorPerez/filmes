// AniList for `services-anilist.e2e.ts` (#4198): its login and its API in memory, in the server's process, so no request leaves
// the machine.
import { AniListSite } from '../../packages/engine/test/sources/anilist-site.ts'

const site = new AniListSite()
site.token = 'anilist-access-e2e'
site.knows(
  { id: 9001, title: 'Jardim de Vidro', year: 2019 },
  { id: 9666, title: 'Adulto', isAdult: true },
)
site.put(9001, { progress: 3, score: 80 })
site.put(9666, { progress: 1 })
const network = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  const { hostname } = new URL(url)
  if (hostname === 'localhost') return network(input, init)
  if (url === 'https://anilist.co/api/v2/oauth/token')
    return Response.json({ access_token: site.token })
  if (hostname === 'graphql.anilist.co') return site.fetch(input, init)
  // No other source is asked again for it, as a failure would be.
  return Response.json({}, { status: 404 })
}
