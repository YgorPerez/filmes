// A copy of the fixture's catalog with more titles (#466, #469): an
// original title on some films and rows in `titulos`, rebuilt into the
// fixture's database. The shared catalog stays as it was, since the
// recorded `evaluate` reports hash every fixture CSV.
import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { rebuild, type Vars } from '../src/index.ts'
import { ROOT, type Fixture } from './fixture.ts'

export interface Titles {
  /** IMDb's original title, by film. */
  readonly originals?: Readonly<Record<string, string>>
  /** Rows of `titulos`: film, title, Fonte. */
  readonly titles?: ReadonlyArray<readonly [string, string, string]>
  /** Other catalog files, by name, with their whole text. */
  readonly files?: Readonly<Record<string, string>>
  /** Lines to add to a catalog file, by name. */
  readonly rows?: Readonly<Record<string, readonly string[]>>
  /** Another title (IMDb's primaryTitle), by film. */
  readonly renamed?: Readonly<Record<string, string>>
}

const withOriginals = (
  csv: string,
  originals: Readonly<Record<string, string>>,
): string =>
  csv
    .split('\n')
    .map((line, i) =>
      line === ''
        ? line
        : i === 0
          ? `${line},titulo_original`
          : `${line},${originals[line.slice(0, line.indexOf(','))] ?? ''}`,
    )
    .join('\n')

/** Rebuilds `fixture` over the catalog copy, and returns the vars that
 * point at it. */
export async function titledCatalog(
  fixture: Fixture,
  { originals = {}, titles = [], files = {}, rows = {}, renamed = {} }: Titles,
): Promise<Vars> {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const [name, lines] of Object.entries(rows))
    appendFileSync(join(catalog, name), lines.map((l) => `${l}\n`).join(''))
  const films = join(catalog, 'filmes.csv')
  for (const [film, title] of Object.entries(renamed))
    writeFileSync(
      films,
      readFileSync(films, 'utf8').replace(
        new RegExp(`^${film},[^,]*`, 'm'),
        `${film},${title}`,
      ),
    )
  writeFileSync(films, withOriginals(readFileSync(films, 'utf8'), originals))
  writeFileSync(
    join(catalog, 'titulos.csv'),
    ['filme_id,titulo,fonte', ...titles.map((row) => row.join(','))].join(
      '\n',
    ) + '\n',
  )
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(catalog, name), text)
  const vars = { FILMES_CATALOGO: catalog }
  await fixture.ok(rebuild, vars)
  return vars
}

/** 30 films with "Alecrim" in their own title, the most voted first, and
 * Maré Baixa (tt9000102), with fewer votes, whose title in Portugal is that
 * word alone (#3816). */
export async function crowdedCatalog(fixture: Fixture) {
  const partial = Array.from({ length: 30 }, (_, i) => `tt93816${10 + i}`)
  const vars = await titledCatalog(fixture, {
    files: {
      'filmes.csv':
        readFileSync(join(ROOT, 'tests/fixture/catalogo/filmes.csv'), 'utf8') +
        partial
          .map((id, i) => `${id},Alecrim ${i},2000,90,${90000 - i},,film,\n`)
          .join(''),
      'titulos_de_paises.csv': 'filme_id,titulo,paises\ntt9000102,Alecrim,PT\n',
    },
  })
  return { vars, partial }
}

export function awardCatalog(fixture: Fixture) {
  return titledCatalog(fixture, {
    files: {
      'entidades.csv':
        readFileSync(
          join(ROOT, 'tests/fixture/catalogo/entidades.csv'),
          'utf8',
        ) + 'Q179808,Palma de Ouro\nQ102427,Oscar\n',
      'arestas.csv':
        readFileSync(join(ROOT, 'tests/fixture/catalogo/arestas.csv'), 'utf8') +
        'tt9000101,premio,Q179808,Wikidata,2026-11-20\n' +
        'tt9000102,premio,Q179808,Wikidata,2026-11-20\n' +
        'tt9000102,premio,Q102427,Wikidata,2026-11-20\n',
    },
  })
}
