// A Pessoa whose taste neighbours are kinder than her, for the Calibração
// da Nota prevista (#210) and its breakdown (#651).
//
// Vera has 9 Notas, 1 to 5, on films of her own (`tt90210NN`, too few
// votes to be Candidates). Users 70, 80 and 90 of the sample rate those 9
// films in the same order and with the same values, but each also gave
// 0,5 to 9 other films: her films sit in the top half of their scale, so
// on her films they are kinder than she is (percentile 0,5 + hers / 2).
// They gave 3 to A Prova (tt9021020), a Candidate where Vera has no Fact.
// With `min_ratings` 9, Vera is read on her own scale.
import { appendFileSync, cpSync } from 'node:fs'
import { join } from 'node:path'
import { rebuild, type Vars } from '../../src/index.ts'
import { ROOT, type Fixture } from '../fixture.ts'

const herFilms = Array.from(
  { length: 9 },
  (_, i) => `tt90210${String(i + 1).padStart(2, '0')}`,
)
export const theirLowFilms = Array.from(
  { length: 9 },
  (_, i) => `tt90210${String(i + 11).padStart(2, '0')}`,
)
export const PROVA = 'tt9021020'
const herRating = (i: number) => (1 + 0.5 * i).toFixed(1)

/** The fixture's Catálogo with Vera and her kinder neighbours, rebuilt. */
export const withKinderNeighbours = async (fixture: Fixture): Promise<Vars> => {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const add = (table: string, lines: ReadonlyArray<string>) =>
    appendFileSync(join(catalog, `${table}.csv`), lines.join('\n') + '\n')
  add('filmes', [
    ...[...herFilms, ...theirLowFilms].map(
      (id, i) => `${id},Filme da Vera ${i + 1},2010,100,500,,film,`,
    ),
    `${PROVA},A Prova,2018,105,60000,,film,`,
  ])
  add(
    'notas',
    herFilms.map(
      (id, i) =>
        `vera,${id},${herRating(i)},2025-0${i + 1}-01,Letterboxd da Vera`,
    ),
  )
  add(
    'notas_gosto_movielens',
    [70, 80, 90].flatMap((user) => [
      ...theirLowFilms.map((id) => `${user},${id},0.5`),
      ...herFilms.map((id, i) => `${user},${id},${herRating(i)}`),
      `${user},${PROVA},3.0`,
    ]),
  )
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return { FILMES_CATALOGO: catalog }
}
