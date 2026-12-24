import { DatabaseSync } from 'node:sqlite'

/** The fixture's own anime are under the votes a Candidato needs, so a test
 * that asks for anime makes Candidatos into them (#3190): Animation, from
 * Japan. */
export function makeAnime(
  { database }: { readonly database: string },
  ...ids: string[]
) {
  using db = new DatabaseSync(database)
  for (const id of ids) {
    db.prepare("INSERT INTO generos_imdb VALUES (?, 9, 'Animation')").run(id)
    db.prepare("INSERT OR REPLACE INTO main_countries VALUES (?, 'Q17')").run(
      id,
    )
  }
}
