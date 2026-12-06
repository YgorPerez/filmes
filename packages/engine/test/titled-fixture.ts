// The fixture rebuilt with title sources (#466), in a copy of its catalog:
// the recorded `evaluate` reports hash the shared one. O Farol de Areia
// (tt9000101) gets the original title "The Sand Lighthouse" and the IMDb BR
// title "O Farol"; `more` adds rows to `titulos.csv` and files to the copy.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { rebuild } from '../src/index.ts'
import { ROOT, type Fixture } from './fixture.ts'

export interface TitleSources {
  /** More `titulos.csv` rows, as `filme_id,titulo,fonte`. */
  readonly titles?: ReadonlyArray<string>
  /** More catalog files, by name. */
  readonly files?: Readonly<Record<string, string>>
}

/** Rebuilds `fixture` from the titled catalog copy; the variables that
 * point the engine at it. */
export const rebuildTitled = async (
  fixture: Fixture,
  more: TitleSources = {},
): Promise<Record<string, string>> => {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const films = join(catalog, 'filmes.csv')
  writeFileSync(
    films,
    readFileSync(films, 'utf8')
      .split('\n')
      .map((line, i) =>
        line === ''
          ? line
          : i === 0
            ? `${line},titulo_original`
            : line.startsWith('tt9000101,')
              ? `${line},The Sand Lighthouse`
              : `${line},`,
      )
      .join('\n'),
  )
  writeFileSync(
    join(catalog, 'titulos.csv'),
    [
      'filme_id,titulo,fonte',
      'tt9000101,O Farol,IMDb BR',
      ...(more.titles ?? []),
    ]
      .map((line) => `${line}\n`)
      .join(''),
  )
  for (const [name, content] of Object.entries(more.files ?? {}))
    writeFileSync(join(catalog, name), content)
  const vars = { FILMES_CATALOGO: catalog }
  await fixture.ok(rebuild, vars)
  return vars
}
