// Loaded only by the live-control and playback fixtures. Move the server clock
// independently of the browser without exposing a production test endpoint.
import { existsSync, readFileSync } from 'node:fs'
const now = Date.now
Date.now = () =>
  now() +
  (existsSync(process.env.DATA_REPO_PATH + '/../advance-clock') ? 1800001 : 0)

// Only fixture catalogue ids map to the one synthetic clip.
process.env.FILMES_PLAYBACK_SOURCES = JSON.stringify(
  readFileSync('../tests/fixture/catalogo/filmes.csv', 'utf8')
    .match(/^tt\d+/gm)
    ?.flatMap((film) => {
      const source = {
        household: 'casa-do-bruno',
        film,
        url: process.env.GOOGLE_STUB_ORIGIN + '/fixture.webm',
      }
      if (film === 'tt9050703') {
        const episode = { ...source, season: 2, episode: 1 }
        return [episode, episode]
      }
      // The playback tests break the first source before or after playback starts.
      return film === 'tt9000101' || film === 'tt9000102'
        ? [source, source]
        : [source]
    }),
)
