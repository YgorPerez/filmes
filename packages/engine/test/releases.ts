import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Fixture } from './fixture.ts'

/** Vila Serena, the entry shown: episodes 1x1 to 3x1. */
export const ORIGINAL = 'tt9050701'
/** Its other release, which only `config/other_releases.toml` pairs. */
export const RELEASE = 'tt9337701'

/** The release's episodes: the first two are 1x1 and 1x2 of the original; the third joins two of its episodes, so it
 * matches none; the fourth is 3x1. */
export const PARTS = ['tt9337711', 'tt9337712', 'tt9337713', 'tt9337714']
/** 1x1, 1x2, 2x1, 2x2 and 3x1 of the original. */
export const CHAPTERS = [
  'tt9050711',
  'tt9050712',
  'tt9050713',
  'tt9050714',
  'tt9050715',
]

/** Writes the release and its episodes into the fixture's database, and the pair into its config. */
export const addReleases = <F extends Pick<Fixture, 'database' | 'config'>>(
  fixture: F,
): F => {
  using db = new DatabaseSync(fixture.database)
  db.prepare(
    `INSERT INTO filmes (id, titulo, ano, ano_fim, votos, nota_imdb, kind, chave_titulo)
     VALUES (?, 'Vila Serena', 2021, 2022, 90000, 8.6, 'show', 'vila serena')`,
  ).run(RELEASE)
  const add = db.prepare(
    "INSERT INTO episodios VALUES (?, ?, 1, ?, 'Parte ' || ?, 2021, 45)",
  )
  PARTS.forEach((part, n) => add.run(part, RELEASE, n + 1, n + 1))
  db.exec(
    `INSERT INTO titulos_busca (filme_id, chave, votos, ano)
     VALUES ('${RELEASE}', 'vila serena', 90000, 2021);
     INSERT INTO titulos_busca_fts (rowid, chave)
     VALUES (last_insert_rowid(), 'vila serena');
     INSERT INTO arestas (filme_id, predicado, entidade_id, fonte, data, fato_id)
     SELECT '${RELEASE}', predicado, entidade_id, fonte, data, 'release-' || fato_id
     FROM arestas WHERE filme_id = '${ORIGINAL}';
     UPDATE rotulos_busca SET filmes = filmes + 1 WHERE entidade_id IN (
       SELECT entidade_id FROM arestas WHERE filme_id = '${RELEASE}')`,
  )
  pairTitles(fixture, ORIGINAL, RELEASE, {
    [PARTS[0]!]: CHAPTERS[0]!,
    [PARTS[1]!]: CHAPTERS[1]!,
    [PARTS[3]!]: CHAPTERS[4]!,
  })
  return fixture
}

/** Pairs two titles of the fixture's database: `release` is hidden behind `original`. `episodes` are the certain matches,
 * release to original. */
export const pairTitles = (
  fixture: Pick<Fixture, 'config'>,
  original: string,
  release: string,
  episodes: Readonly<Record<string, string>> = {},
) =>
  appendFileSync(
    join(fixture.config, 'other_releases.toml'),
    [
      '',
      '[[works]]',
      `original = "${original}"`,
      `release = "${release}"`,
      '[works.episodes]',
      ...Object.entries(episodes).map(([from, to]) => `${from} = "${to}"`),
      '',
    ].join('\n'),
  )
