import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

/** Three films as entries of MyAnimeList (#4199). They count once the test has the map made too (`updateAnimeMap`). */
export function addMalFilms(fixture: { config: string }) {
  appendFileSync(
    join(fixture.config, 'anime_ids.toml'),
    ['tt9115502', 'tt9271301', 'tt9271303']
      .map(
        (title, n) => `
[[entries]]
site = "mal"
id = ${9_990_001 + n}
title = "${title}"
`,
      )
      .join(''),
  )
}
