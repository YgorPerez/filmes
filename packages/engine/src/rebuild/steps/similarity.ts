// `70_parecenca`: the similarity precompute (schema in `51_parecenca.sql`):
// each tag's mean over the genome, each MovieLens tag's rarity, the norm
// of each film's MovieLens tag vector, each film's own tags for the Clima
// (#439), and each TMDB keyword's search key and rarity with the norm of
// each film's keyword vector (#1404), and the films on either side of a
// MovieLens neighbour row (#1406). `ln` is the connection's function
// (`sqlite/functions.ts`), as Python registered `math.log`.

import { Effect } from 'effect'
import { OWN_TAG_POSITIONS } from '../../runtime/Weights.ts'
import { num, text } from '../../sqlite/row.ts'
import type { Step } from './Step.ts'

export const similarity: Step = {
  name: '70_parecenca',
  load: (db) =>
    Effect.gen(function* () {
      yield* db.run(`
        INSERT INTO tags_no_catalogo (fonte, tag, valor)
        SELECT 'genoma', tag, sum(relevancia) * 1.0 / (SELECT count(DISTINCT filme_id) FROM genoma)
        FROM genoma GROUP BY tag`)
      yield* db.run(`
        INSERT INTO tags_no_catalogo (fonte, tag, valor)
        SELECT 'tags_movielens', tag, ln((SELECT count(DISTINCT filme_id) FROM tags_movielens) * 1.0 / count(*))
        FROM tags_movielens GROUP BY tag`)
      yield* db.run(`
        INSERT INTO posicoes_das_tags (fonte, filme_id, tag, posicao)
        SELECT 'genoma', filme_id, tag, posicao FROM (
          SELECT g.filme_id, g.tag, RANK() OVER (PARTITION BY g.filme_id ORDER BY g.relevancia - m.valor DESC) AS posicao
          FROM genoma g JOIN tags_no_catalogo m ON m.fonte = 'genoma' AND m.tag = g.tag)
        WHERE posicao <= ${OWN_TAG_POSITIONS}`)
      yield* db.run(`
        INSERT INTO posicoes_das_tags (fonte, filme_id, tag, posicao)
        SELECT 'tags_movielens', filme_id, tag, posicao FROM (
          SELECT filme_id, tag, RANK() OVER (PARTITION BY filme_id ORDER BY usuarios DESC) AS posicao
          FROM tags_movielens)
        WHERE posicao <= ${OWN_TAG_POSITIONS}`)
      const norms = new Map<string, number>()
      for (const row of yield* db.all(`
            SELECT t.filme_id, t.usuarios, r.valor FROM tags_movielens t
            JOIN tags_no_catalogo r ON r.fonte = 'tags_movielens' AND r.tag = t.tag
            ORDER BY t.filme_id, t.tag`)) {
        const film = text(row, 'filme_id')
        const term = Math.log1p(num(row, 'usuarios')) * num(row, 'valor')
        norms.set(film, (norms.get(film) ?? 0) + term * term)
      }
      for (const [film, square] of norms)
        yield* db.run(
          'INSERT INTO normas_tags_movielens (filme_id, norma) VALUES (?, ?)',
          film,
          Math.sqrt(square),
        )
      yield* db.run(`
        INSERT INTO filmes_na_vizinhanca (filme_id)
        SELECT filme_id FROM vizinhos UNION SELECT vizinho_id FROM vizinhos`)
      yield* db.run(`
        INSERT INTO palavras_tmdb_no_catalogo (palavra, chave, raridade)
        SELECT palavra, search_key(palavra), ln((SELECT count(DISTINCT filme_id) FROM palavras_chave_tmdb) * 1.0 / count(*))
        FROM palavras_chave_tmdb GROUP BY palavra`)
      yield* db.run(`
        INSERT INTO normas_palavras_tmdb (filme_id, norma)
        SELECT k.filme_id, sqrt(sum(r.raridade * r.raridade)) FROM palavras_chave_tmdb k
        JOIN palavras_tmdb_no_catalogo r ON r.palavra = k.palavra
        GROUP BY k.filme_id`)
    }),
}
