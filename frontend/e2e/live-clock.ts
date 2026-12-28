// Loaded only by the live-control and playback fixtures. Move the server clock
// independently of the browser without exposing a production test endpoint.
import { existsSync, readFileSync } from 'node:fs'
const now = Date.now
Date.now = () =>
  now() +
  (existsSync(process.env.DATA_REPO_PATH + '/../advance-clock') ? 1800001 : 0)

// Only fixture catalogue ids map to synthetic clips, in two resolutions.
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
      // Keep one title with a single source for browser fallback to VLC.
      (target.film === 'tt9000301'
        ? [[48, '/fixture.webm']]
        : target.film === 'tt9000106'
          ? // 4K and HD for the quality switch, in clips that decode to them: a
            // pick only plays a file whose picture has its quality (#4631).
            [
              [2160, '/fixture-wide-2160.webm'],
              [720, '/fixture-wide-720.webm'],
            ]
          : [
              [48, '/fixture.webm'],
              [96, '/fixture-96.webm'],
            ]
      ).map(([resolution, clip]) => ({
        resolution,
        household: 'casa-do-bruno',
        ...target,
        url: process.env.GOOGLE_STUB_ORIGIN! + clip,
      })),
    ),
)
