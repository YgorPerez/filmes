// The query of a Pessoa's import page, for its two routes (Meu gosto's and
// another Pessoa's `importar`).
import {
  changesOf,
  countOf,
  isImportForm,
  isImportNotice,
  isImportRefusal,
} from './import-action'

/** Each source the import reads, as the Guia de início's "Traga o seu
 * gosto" names it (#1512): `fonte` on the import page opens its row. */
export const IMPORT_SOURCES = [
  'letterboxd',
  'trakt',
  'imdb',
  'netflix',
  'tvtime',
  'simkl',
  'csv',
] as const

export type ImportSource = (typeof IMPORT_SOURCES)[number]

const isImportSource = (value: unknown): value is ImportSource =>
  (IMPORT_SOURCES as readonly unknown[]).includes(value)

/** The import page of `path` with the row of `source` open. */
export const sourcePath = (path: string, source: ImportSource) =>
  `${path}?fonte=${source}`

/** The import page's query, as its routes keep it: what the last form
 * did (`feito`, with `novos` (a removal's Fatos out, #932), `notas`, `vistos`, `mudaram`, `mudou`,
 * `iguais`, `lista`, `fora`, Trakt's `series`, `episodios` and `semseries`
 * (the shows that did not come), and Netflix's `seriesfora` (the series
 * episodes left out)) or why not (`erro`, with the form it came from in
 * `de`), and the source row to open (`fonte`, #1512). */
export const importsSearch = (search: Record<string, unknown>) => ({
  fonte: isImportSource(search.fonte) ? search.fonte : undefined,
  feito: isImportNotice(search.feito) ? search.feito : undefined,
  erro: isImportRefusal(search.erro) ? search.erro : undefined,
  de: isImportForm(search.de) ? search.de : undefined,
  novos: countOf(search.novos),
  notas: countOf(search.notas),
  vistos: countOf(search.vistos),
  mudaram: countOf(search.mudaram),
  mudou: typeof search.mudou === 'string' ? search.mudou : undefined,
  iguais: countOf(search.iguais),
  lista: countOf(search.lista),
  fora: countOf(search.fora),
  series: countOf(search.series),
  episodios: countOf(search.episodios),
  semseries: String(search.semseries) === '1' ? 1 : undefined,
  seriesfora: countOf(search.seriesfora),
})

/** What the last form did, as the page shows it, from the query. */
export const doneOf = ({
  feito,
  novos,
  notas,
  vistos,
  mudaram,
  mudou,
  iguais,
  lista,
  fora,
  series,
  episodios,
  semseries,
  seriesfora,
}: ReturnType<typeof importsSearch>) =>
  feito && {
    notice: feito,
    facts: novos ?? 0,
    ratings: notas ?? 0,
    seen: vistos ?? 0,
    changed: mudaram ?? 0,
    changes: changesOf(mudou),
    repeated: iguais ?? 0,
    watchlist: lista ?? 0,
    outside: fora,
    shows: series,
    episodes: episodios,
    showsMissing: semseries === 1 || undefined,
    series: seriesfora,
  }
