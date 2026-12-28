// Loaded only by the live-control and playback fixtures. Move the server clock
// independently of the browser without exposing a production test endpoint.
import { existsSync, readFileSync } from 'node:fs'
const now = Date.now
Date.now = () =>
  now() +
  (existsSync(process.env.DATA_REPO_PATH + '/../advance-clock') ? 1800001 : 0)

// The player checks the decoded dimensions before switching quality.
function clips(film: string) {
  if (film === 'tt9000106')
    return [
      { resolution: 1080, path: '/fixture-wide-1080.webm' },
      { resolution: 720, path: '/fixture-wide-720.webm' },
    ]
  const first = { resolution: 48, path: '/fixture.webm' }
  // Keep one title with a single source for browser fallback to VLC.
  if (film === 'tt9000301') return [first]
  return [first, { resolution: 96, path: '/fixture-96.webm' }]
}

process.env.FILMES_PLAYBACK_SOURCES = JSON.stringify(
  readFileSync('../tests/fixture/catalogo/filmes.csv', 'utf8')
    .match(/^tt\d+/gm)
    ?.flatMap((id) =>
      id === 'tt9050703'
        ? [
            { film: id, season: 1, episode: 2 },
            { film: id, season: 2, episode: 1 },
            { film: id, season: 2, episode: 1, household: 'outra-sala' },
          ]
        : id === 'tt9347401'
          ? [{ film: id, season: 1, episode: 101 }]
          : [{ film: id }],
    )
    .flatMap((target) =>
      clips(target.film).map(({ resolution, path }) => ({
        resolution,
        household: 'casa-do-bruno',
        ...target,
        url: process.env.GOOGLE_STUB_ORIGIN + path,
      })),
    ),
)
