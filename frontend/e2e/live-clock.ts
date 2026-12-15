// Loaded only by the live-control and playback fixtures. Move the server clock
// independently of the browser without exposing a production test endpoint.
import { existsSync, readFileSync } from 'node:fs'
const now = Date.now
Date.now = () =>
  now() +
  (existsSync(process.env.DATA_REPO_PATH + '/../advance-clock') ? 1800001 : 0)

// Only fixture catalogue ids map to the same synthetic clip in two resolutions.
process.env.FILMES_PLAYBACK_SOURCES = JSON.stringify(
  readFileSync('../tests/fixture/catalogo/filmes.csv', 'utf8')
    .match(/^tt\d+/gm)
    ?.flatMap((film) =>
      // Keep one title with a single source for browser fallback to VLC.
      (film === 'tt9000301' ? [48] : [48, 96]).map((resolution) => ({
        resolution,
        household: 'casa-do-bruno',
        film,
        ...(film === 'tt9050703' ? { season: 2, episode: 1 } : {}),
        url:
          process.env.GOOGLE_STUB_ORIGIN +
          (resolution === 48 ? '/fixture.webm' : '/fixture-96.webm'),
      })),
    ),
)
