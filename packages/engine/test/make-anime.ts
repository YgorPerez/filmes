import { DatabaseSync } from 'node:sqlite'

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
  using db = new DatabaseSync(database)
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
