// `22_chaves_de_titulo`: each film's title folded as the search folds it
// (`search_key`), so the Galeria sorts by title through an index (#554).
// A column, not an index on the expression: a plain SQLite client can
// still write `filmes` without the engine's functions.

import { Effect } from 'effect'
import type { Step } from './Step.ts'

export const titleKeys: Step = {
  name: '22_chaves_de_titulo',
  load: (db) =>
    Effect.asVoid(
      db.run('UPDATE filmes SET chave_titulo = search_key(titulo)'),
    ),
}
