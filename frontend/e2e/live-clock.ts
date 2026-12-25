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
      (target.film === 'tt9000301' ? [48] : [48, 96]).map((resolution) => ({
        // Advertise 4K and HD for the quality switch, using the same tiny clips.
        resolution:
          target.film === 'tt9000106'
            ? resolution === 48
              ? 2160
              : 720
            : resolution,
        household: 'casa-do-bruno',
        ...target,
        url:
          process.env.GOOGLE_STUB_ORIGIN +
          (resolution === 48 ? '/fixture.webm' : '/fixture-96.webm'),
      })),
    ),
)
