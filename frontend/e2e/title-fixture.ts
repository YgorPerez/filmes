// A film and a series with a whole page (#4437): the fixture's have no more
// than two people in the cast and three titles like them, which would time a
// part with nothing to draw.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { recordPosters } from './shelf-posters.ts'

/** Both on Bruno's Início. */
export const FILM = { id: 'tt9001004', path: '/filme/tt9001004' } as const
export const SHOW = { id: 'tt9050701', path: '/serie/tt9050701' } as const

/** What the page takes from TMDB's cast. */
export const CAST = 10
/** The Parecidos a page starts with (`similar-titles.ts`, in the engine). */
export const SIMILAR = 24
const PAGES = [
  // The TMDB id of the series is the fixture's own recording.
  { ...FILM, kind: 'film', tmdb: 9001004, extras: 'extras-9001004', to: 1 },
  { ...SHOW, kind: 'show', tmdb: 9501, extras: 'extras-tv-9501', to: 2 },
]

const numbered = (count: number) =>
  Array.from({ length: count }, (_, at) => at + 1)
const likeId = (to: number, n: number) =>
  `tt944${to}${String(n).padStart(3, '0')}`

/** The pictures of both pages by width, to draw before any timing. */
export const pictures = () =>
  PAGES.flatMap(({ id, to }) => [
    ...[185, 342, 500].map((width) => ({ id, width })),
    { id: `wide${to}`, width: 1280 },
    ...numbered(CAST).map((n) => ({ id: `face${to}x${n}`, width: 185 })),
    ...numbered(SIMILAR + 6).flatMap((n) =>
      [185, 342, 500].map((width) => ({ id: likeId(to, n), width })),
    ),
  ])

/** Gives the film and the series in `database` more like them, and TMDB's
 * answers in `folder` their cast and pictures. */
export function fillTitles(database: string, folder: string) {
  {
    using db = new DatabaseSync(database)
    const title = db.prepare(
      `INSERT INTO filmes (id, titulo, ano, duracao_min, votos, nota_imdb, kind)
       VALUES (?, ?, 2015, 100, ?, 7, ?)`,
    )
    const neighbour = db.prepare(
      `INSERT INTO vizinhos (filme_id, vizinho_id, base, ambos, fonte, data, fato_id)
       VALUES (?, ?, 500, ?, 'MovieLens ml-32m', '2023-10-13', ?)`,
    )
    db.exec('BEGIN IMMEDIATE')
    for (const { id, kind, to } of PAGES)
      for (const n of numbered(SIMILAR + 6)) {
        const like = likeId(to, n)
        // Few votes: Início goes on without them.
        title.run(like, `Parecido ${to}.${n}`, 5000 + n, kind)
        neighbour.run(id, like, 450 - n, `title-pages-${to}-${n}`)
      }
    db.exec('COMMIT')
  }
  recordPosters(database, folder)
  for (const { tmdb, extras, to } of PAGES)
    writeFileSync(
      join(folder, 'tmdb', `${extras}.json`),
      JSON.stringify({
        id: tmdb,
        keywords: { keywords: [] },
        aggregate_credits: { cast: [], crew: [] },
        credits: {
          cast: numbered(CAST).map((n) => ({
            id: 9_440_000 + to * 100 + n,
            name: `Pessoa ${n}`,
            character: `Papel ${n}`,
            profile_path: `/face${to}x${n}.jpg`,
            order: n,
          })),
          crew: [],
        },
        images: {
          backdrops: [
            { file_path: `/wide${to}.jpg`, iso_639_1: null, vote_average: 5 },
          ],
          logos: [],
          posters: [],
        },
      }),
    )
}
