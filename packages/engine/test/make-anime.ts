import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** How long a write waits for a server that writes to the same file (#4732),
 * as the engine's own. */
const BUSY_TIMEOUT_MS = 5000

/** The fixture's own anime are under the votes a Candidato needs, so a test
 * that asks for anime makes Candidatos into them (#3190): Animation, from
 * Japan. */
export function makeAnime(
  fixture: { readonly database: string },
  ...ids: string[]
) {
  for (const id of ids) makeAnimation(fixture, id, { country: 'Q17' })
}

/** Makes a title an animation of only that original language or country, by
 * their Wikidata items (#4186). */
export function makeAnimation(
  { database }: { readonly database: string },
  id: string,
  from: { readonly language?: string; readonly country?: string },
) {
  using db = new DatabaseSync(database, { timeout: BUSY_TIMEOUT_MS })
  db.prepare(
    "INSERT OR REPLACE INTO generos_imdb VALUES (?, 9, 'Animation')",
  ).run(id)
  db.prepare('DELETE FROM idiomas_originais WHERE filme_id = ?').run(id)
  db.prepare('DELETE FROM main_countries WHERE film_id = ?').run(id)
  if (from.language !== undefined)
    db.prepare(
      "INSERT INTO idiomas_originais VALUES (?, ?, ?, NULL, 'x', 'Wikidata', '2026-11-20')",
    ).run(`anime-${id}`, id, from.language)
  if (from.country !== undefined) {
    db.prepare("INSERT OR IGNORE INTO entidades VALUES (?, 'x')").run(
      from.country,
    )
    db.prepare('INSERT INTO main_countries VALUES (?, ?)').run(id, from.country)
  }
}

/** Give Vila Serena Hibike! Euphonium's recorded themes. Episodes 8 and 13 carry spoilers. */
export function addThemes(fixture: { database: string; config: string }) {
  makeAnime(fixture, 'tt9050701')
  appendFileSync(
    join(fixture.config, 'anime_ids.toml'),
    `
[[entries]]
site = "mal"
id = 27989
title = "tt9050701"
ranges = [{ first = 8, last = 8, season = 2, episode = 1 }, { first = 13, last = 13, season = 3, episode = 1 }]
`,
  )
}

export function addWatchOrder(fixture: { database: string }) {
  makeAnime(fixture, 'tt9016501', 'tt9016502', 'tt9016503', 'tt9016504')
}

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
