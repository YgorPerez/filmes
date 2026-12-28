// A catalog long enough for the timings of a long list (#4440): the fixture
// has five or six pages of titles, and each comes twice more.

import { DatabaseSync } from 'node:sqlite'

const COPIES = 2

/** Writes the copies into `database`, each with its own id, name and votes:
 * they fall between the others in the list, most votes first. */
export function lengthenCatalog(database: string) {
  using db = new DatabaseSync(database)
  for (let copy = 1; copy <= COPIES; copy++)
    db.exec(
      `INSERT INTO filmes (id, titulo, ano, duracao_min, votos, nota_imdb, kind, ano_fim, chave_titulo)
       SELECT 'tt${copy}' || substr(id, 3), titulo || ' ${copy + 1}', ano, duracao_min,
              votos + ${copy}, nota_imdb, kind, ano_fim, chave_titulo || ' ${copy + 1}'
       FROM filmes WHERE length(id) = 9`,
    )
}
