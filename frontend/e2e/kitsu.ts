// Kitsu for `kitsu.e2e.ts` (#4200): its login and its API in memory, in the server's process, so no request leaves the machine.
// Beside the fixture's copy, `kitsu.json` is her list as the test last left it, and `kitsu-now.json` is what Kitsu has.
import {
  appendFileSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  KitsuSite,
  type KitsuEntry,
} from '../../packages/engine/test/sources/kitsu-site.ts'

const beside = (name: string) =>
  join(String(process.env.DATA_REPO_PATH), '..', name)
const site = new KitsuSite().knows({
  id: 701,
  title: 'Vila Serena',
  episodes: 2,
  ageRating: 'PG',
})
appendFileSync(
  join(String(process.env.FILMES_CONFIG), 'anime_ids.toml'),
  `
[[entries]]
site = "kitsu"
id = 701
title = "tt9050701"
ranges = [{ first = 1, last = 2, season = 1, episode = 1 }]
`,
)
const network = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const { hostname } = new URL(
    input instanceof Request ? input.url : String(input),
  )
  if (hostname === 'localhost') return network(input, init)
  if (hostname !== 'kitsu.app') return Response.json({}, { status: 404 })
  const file = beside('kitsu.json')
  if (existsSync(file)) {
    const hers = JSON.parse(readFileSync(file, 'utf8')) as Record<
      string,
      Partial<KitsuEntry>
    >
    rmSync(file)
    for (const [anime, entry] of Object.entries(hers))
      site.put(Number(anime), entry)
  }
  const answer = await site.fetch(input, init)
  writeFileSync(
    beside('kitsu-now.json'),
    JSON.stringify({
      entries: site.entries,
      logins: site.logins.map(({ path, body }) => [path, body.grant_type]),
    }),
  )
  return answer
}
