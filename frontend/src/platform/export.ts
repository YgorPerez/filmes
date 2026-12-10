// Export (map #72, W6; #286): a Pessoa's Notas as the IMDb ratings CSV, the
// file the MovieLens and Simkl imports take, or as the CSVs Letterboxd
// imports: her diary, her watchlist and each of her Listas (#1301). The
// engine writes the file (`exportRatings`, `exportFilmList`); this hands it
// to the browser as a download, from her Importar e exportar page. Server
// only.

import {
  exportFilmList,
  exportRatings,
  type Engine,
  type ExportFormat,
  type ExportResult,
  type FilmListExport,
  type Outcome,
} from '@filmes/engine'
import { importsPath } from '#/content/paths'
import { currentOwner } from './auth'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** What the download needs from the engine. */
export interface Exporter {
  /** The file of the Pessoa with this slug, in `format`. */
  file(person: string, format: ExportFormat): Promise<Outcome<ExportResult>>
  /** The Lista `id` in Letterboxd's list CSV, as `viewer` may see it. */
  list(id: string, viewer: string): Promise<Outcome<FilmListExport>>
}

export function exporterFromEngine(engine: Engine): Exporter {
  return {
    file: (person, format) => engine.run(exportRatings(person, format)),
    list: (id, viewer) => engine.run(exportFilmList({ id, viewer })),
  }
}

/** The file's name on the Dono's disk. */
export const csvFileName = (person: string, format: ExportFormat) =>
  `filmes-${person.replace(/[^\w-]/g, '_')}-${format}.csv`

/** A Lista's file name: its title, made safe, and its id. */
export const listFileName = (title: string, id: string) => {
  const name = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `filmes-lista-${name || id}.csv`
}

const back = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

/** No Pessoa to go back to: Pessoas says the download found no one. */
const gone = () => back('/pessoas?erro=baixar')

/** `GET /exportar/<format>.csv?pessoa=<slug>`: the file, as the engine wrote it,
 * byte for byte. Only a Dono gets it (the page gate does not cover this
 * route). A Pessoa that is gone goes back to Pessoas; any other failure, to
 * her page, which says the file did not come. */
export async function csvDownload(
  request: Request,
  owner: Owner | null,
  exporter: Exporter,
  format: ExportFormat,
): Promise<Response> {
  if (!owner)
    return new Response(null, {
      status: 303,
      headers: { Location: '/entrar', 'Cache-Control': 'no-store' },
    })
  const person = new URL(request.url).searchParams.get('pessoa')?.trim()
  if (!person) return gone()
  const file = await exporter.file(person, format)
  if (file.exitCode !== 0) {
    if (file.output.error.code === 'unknown_person') return gone()
    logEngineError(file)
    // Her page; the Dono's own goes on to Meu gosto with the query.
    return back(`/pessoas/${encodeURIComponent(person)}?erro=exportar`)
  }
  return attachment(
    file.output.content,
    csvFileName(file.output.person, format),
  )
}

/** The CSV as a download named `name`. */
const attachment = (content: string, name: string) =>
  new Response(content, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })

/** `GET /exportar/letterboxd-lista.csv?lista=<id>`: one of her Listas in
 * Letterboxd's list CSV (#1301), as the logged-in Dono may see it. A Lista
 * she may not see goes back to her Listas; any other failure, to her
 * Importar e exportar page, which says the file did not come. */
export async function listCsvDownload(
  request: Request,
  owner: Owner | null,
  exporter: Exporter,
): Promise<Response> {
  if (!owner)
    return new Response(null, {
      status: 303,
      headers: { Location: '/entrar', 'Cache-Control': 'no-store' },
    })
  const id = new URL(request.url).searchParams.get('lista')?.trim()
  if (!id) return back('/listas')
  const file = await exporter.list(id, owner.person)
  if (file.exitCode !== 0) {
    if (file.output.error.code === 'not_found') return back('/listas')
    logEngineError(file)
    return back(`${importsPath(owner.person, true)}?erro=exportar`)
  }
  return attachment(
    file.output.content,
    listFileName(file.output.title, file.output.id),
  )
}

/** The app's download: the logged-in Dono, the process's engine. */
export const serveCsvDownload = async (
  request: Request,
  format: ExportFormat,
) =>
  csvDownload(
    request,
    await currentOwner(request),
    exporterFromEngine(appEngine()),
    format,
  )

/** The app's Lista download. */
export const serveListCsvDownload = async (request: Request) =>
  listCsvDownload(
    request,
    await currentOwner(request),
    exporterFromEngine(appEngine()),
  )
