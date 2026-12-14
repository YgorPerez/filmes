import type { QueueActionCommand } from './imports-input'
import type { MutationFields } from '#/content/form-fields'
import type { CsvMapping } from '@filmes/engine'
import { csvMappingOf } from './csv-map'
import { field, within } from './form-fields'

// What the Imports pages can ask and what they hear back in their query.
// A Pessoa's imports page posts to `/importar/<slug>/acao` (an upload, the
// RSS, removing an import); the resolution queue posts to `/fila/acao`.
// Shared by the pages and the server (`platform/imports.ts`), so nothing
// here imports the engine.

/** A file as uploaded (a ZIP, IMDb's CSV or Simkl's JSON): its name and its
 * bytes. */
type Upload = { original: string; content: Uint8Array }

/** What the Dono asks on a Pessoa's imports page. The upload says nothing
 * of where the file came from: the server tells it by what is inside. */
export type ImportAction =
  | ({ kind: 'upload' } & Upload)
  | { kind: 'rss'; user: string }
  | { kind: 'remove'; file: string }
  // Her Trakt by the API (#269): a public username, or null for her
  // connected account or the username she was linked to before.
  | { kind: 'trakt-sync'; user: string | null }
  // "Enviar tudo ao Trakt" (#1301): her Já vistos and Notas to her own
  // connected account, only on her own page.
  | { kind: 'trakt-send' }
  // A CSV of anywhere, with the columns she mapped (#645).
  | ({ kind: 'csv'; mapping: CsvMapping } & Upload)

/** What the engine runs: the upload once its service is known. */
export type ImportRun =
  | ({
      kind: 'letterboxd' | 'trakt' | 'imdb' | 'simkl' | 'tvtime' | 'netflix'
    } & Upload)
  | Exclude<ImportAction, { kind: 'upload' }>

/** What the Dono decides on the queue. */
export type QueueAction =
  | { kind: 'confirm'; id: string; film: string }
  | { kind: 'discard'; id: string; reason: string }
  | { kind: 'reopen'; id: string }
  | { kind: 'reprocess' }

/** The biggest upload the server reads: a Letterboxd, Trakt or Simkl
 * export of years of films, or IMDb's CSV, is a few megabytes. Nginx lets 25 MB
 * through. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

/** A Letterboxd user, as the engine takes it. */
const LETTERBOXD_USER = '[A-Za-z0-9_]+'

const USER_FORMS = [
  new RegExp(`^@?(${LETTERBOXD_USER})$`),
  new RegExp(
    `^(?:https?://)?(?:www\\.)?letterboxd\\.com/(${LETTERBOXD_USER})(?:[/?#].*)?$`,
    'i',
  ),
]

/** The user in what the Dono typed: `ygorperez`, `@ygorperez` or the
 * profile's address (`https://letterboxd.com/ygorperez/`); null when it is
 * none of them. */
function letterboxdUser(typed: string): string | null {
  for (const form of USER_FORMS) {
    const user = form.exec(typed)?.[1]
    if (user !== undefined) return user
  }
  return null
}

/** A Trakt user as its profile's address has it. */
const TRAKT_USER = '[A-Za-z0-9][A-Za-z0-9_.-]*'

const TRAKT_FORMS = [
  new RegExp(`^@?(${TRAKT_USER})$`),
  new RegExp(
    `^(?:https?://)?(?:www\\.|app\\.)?trakt\\.tv/users/(${TRAKT_USER})(?:[/?#].*)?$`,
    'i',
  ),
]

/** The user in what the Dono typed: `olga`, `@olga` or the profile's
 * address (`https://trakt.tv/users/olga`); null when it is none of them. */
function traktUser(typed: string): string | null {
  for (const form of TRAKT_FORMS) {
    const user = form.exec(typed.trim())?.[1]
    if (user !== undefined) return user
  }
  return null
}

/** The reason a discard records when the Dono gives none (the CLI's
 * default). */
const DEFAULT_DISCARD_REASON = 'ignorar'

/** Why an import form cannot run, before the engine sees it. */
type ImportFormError =
  | 'pedido'
  | 'arquivo'
  | 'consentimento'
  | 'usuario'
  | 'trakt-usuario'

/** The form → the action. An upload with no file is `arquivo`; the RSS
 * with something that is no Letterboxd user is `usuario`, and without the
 * Pessoa's consent `consentimento`, unless `own` (the Dono's own page,
 * where she answers for herself). */
export async function parseImport(
  form: MutationFields,
  own = false,
): Promise<ImportAction | ImportFormError> {
  const parse = IMPORT_PARSERS.get(field(form, 'acao') ?? '')
  return parse ? parse(form, own) : 'pedido'
}

type ImportParser = (
  form: MutationFields,
  own: boolean,
) => ImportAction | ImportFormError | Promise<ImportAction | ImportFormError>

/** Whether the Pessoa said yes to reading her profile: on the Dono's own
 * page (`own`) she answers for herself. */
const consented = (form: MutationFields, own: boolean) =>
  own || field(form, 'consentimento') === 'sim'

/** The file of the form, or null without one. */
const uploadOf = async (form: MutationFields, fallback: string) => {
  const file = form.get('arquivo')
  if (file === null || typeof file === 'string' || file.size === 0) return null
  return {
    original: file.name || fallback,
    content: new Uint8Array(await file.arrayBuffer()),
  }
}

/** A file uploaded: a ZIP, IMDb's CSV or Simkl's JSON. */
const parseUpload: ImportParser = async (form) => {
  const upload = await uploadOf(form, 'import.zip')
  return upload ? { kind: 'upload', ...upload } : 'arquivo'
}

/** A CSV with its mapping (#645). */
const parseCsv: ImportParser = async (form) => {
  const upload = await uploadOf(form, 'import.csv')
  if (upload === null) return 'arquivo'
  const mapping = csvMappingOf(form)
  return mapping ? { kind: 'csv', mapping, ...upload } : 'pedido'
}

/** Her Letterboxd profile's diary. */
const parseRss: ImportParser = (form, own) => {
  const user = letterboxdUser(field(form, 'usuario') ?? '')
  if (user === null) return 'usuario'
  return consented(form, own) ? { kind: 'rss', user } : 'consentimento'
}

/** Her Trakt by the API: a public username, or none for her account. */
const parseTrakt: ImportParser = (form, own) => {
  const typed = field(form, 'usuario')
  if (!typed) return { kind: 'trakt-sync', user: null }
  const user = traktUser(typed)
  if (user === null) return 'trakt-usuario'
  return consented(form, own) ? { kind: 'trakt-sync', user } : 'consentimento'
}

/** Each form's action, by its `acao`. */
const IMPORT_PARSERS: ReadonlyMap<string, ImportParser> = new Map([
  ['arquivo', parseUpload],
  ['rss', parseRss],
  [
    'remover',
    (form) => {
      const file = field(form, 'arquivo')
      return file ? { kind: 'remove', file } : 'pedido'
    },
  ],
  ['trakt', parseTrakt],
  ['trakt-enviar', (_, own) => (own ? { kind: 'trakt-send' } : 'pedido')],
  ['csv', parseCsv],
])

export function parseQueue(
  form: QueueActionCommand['data'],
): QueueAction | null {
  const action = form.action?.trim() || undefined
  if (action === 'reprocessar') return { kind: 'reprocess' }
  const id = form.id?.trim() || undefined
  if (!id) return null
  if (action === 'confirmar') {
    const film = form.film?.trim() || undefined
    return film ? { kind: 'confirm', id, film } : null
  }
  if (action === 'descartar')
    return {
      kind: 'discard',
      id,
      reason: form.reason?.trim() || DEFAULT_DISCARD_REASON,
    }
  if (action === 'reabrir') return { kind: 'reopen', id }
  return null
}

// --- what comes back -------------------------------------------------------------

const IMPORT_NOTICES = [
  // A ZIP, the IMDb CSV, the Simkl backup or the RSS imported: `novos`
  // Fatos more.
  'letterboxd',
  'rss',
  'trakt',
  'imdb',
  'simkl',
  'tvtime',
  // Her Netflix viewing history (#644): `series` episodes left out.
  'netflix',
  // A CSV of anywhere, as she mapped it (#645).
  'csv',
  // The same file again: kept once, nothing new.
  'repetido',
  // An import removed: `novos` Fatos less.
  'removido',
  // Her Trakt read by the API (#269): `novos` Fatos more.
  'sincronizado',
  // The same, by her username: Trakt refused her connection, and she has to
  // connect it again.
  'reconectar',
  // "Enviar tudo ao Trakt" (#1301): `vistos` films into her Trakt history,
  // `notas` Notas, `fora` films Trakt did not know.
  'enviado',
] as const

export type ImportNotice = (typeof IMPORT_NOTICES)[number]

const IMPORT_REFUSALS = [
  'pedido',
  // No file, or a file its service's reader refused.
  'arquivo',
  // A file of none of Letterboxd, Trakt, IMDb, Simkl, TV Time or Netflix.
  'origem',
  'grande',
  // The RSS without the Pessoa's yes.
  'consentimento',
  // The RSS with something that is no Letterboxd user's name or address.
  'usuario',
  // No public RSS for that user.
  'rss',
  // Letterboxd did not answer.
  'fonte',
  // The import to remove is gone.
  'item',
  // Her Trakt by the API (#269): no such user (or not a username), a
  // private profile, nothing to read (no connection nor username), a
  // server with no Trakt, Trakt not answering.
  'trakt-usuario',
  'trakt-privado',
  'trakt-sem',
  'trakt-off',
  'trakt-fonte',
  // Enviar tudo ao Trakt (#1301): Trakt refused her connection, or the
  // send failed half way.
  'trakt-recusou',
  'trakt-envio',
  // A file of Importar e exportar did not come (#1301).
  'exportar',
  // The Conta made as many imports today as `[quotas] imports_per_day`
  // allows (#527).
  'limite-imports',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const

export type ImportRefusal = (typeof IMPORT_REFUSALS)[number]

const QUEUE_NOTICES = [
  'confirmado',
  'descartado',
  // A decision taken back: the film is in the queue again (#274).
  'reaberto',
  // The same decision again: nothing changed.
  'igual',
  // Asked TMDB again: `resolvidos` left the queue, `restam` wait.
  'reprocessado',
] as const

export type QueueNotice = (typeof QUEUE_NOTICES)[number]

const QUEUE_REFUSALS = [
  'pedido',
  // Not a tconst, nor an IMDb or TMDB film link.
  'filme',
  // A TMDB link with no IMDb id.
  'sem-imdb',
  // Someone decided on it first.
  'item',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const

export type QueueRefusal = (typeof QUEUE_REFUSALS)[number]

/** The import page's forms a refusal can belong to, so it shows under the
 * one that was sent (`?de=` of the action, back in the page's query): the
 * guided Letterboxd upload, the other services' upload, the profile and
 * the Trakt read by the API (#269). */
const IMPORT_FORMS = [
  'letterboxd',
  'outro',
  'perfil',
  'trakt',
  // The Trakt ZIP, folded in the Trakt slip (#274).
  'trakt-zip',
  // Another CSV, with its mapping (#645).
  'csv',
] as const

export type ImportForm = (typeof IMPORT_FORMS)[number]

/** The form a refusal shows under: the profile's are the profile's, an
 * upload's the upload that was sent (`sent`, the Letterboxd one when it is
 * not known); the others belong to the page. */
export function refusedForm(
  refusal: ImportRefusal,
  sent: ImportForm | undefined,
): ImportForm | null {
  if (sent === 'trakt') return 'trakt'
  if (
    sent === 'csv' &&
    ['arquivo', 'origem', 'grande', 'pedido'].includes(refusal)
  )
    return 'csv'
  if (['consentimento', 'usuario', 'rss', 'fonte'].includes(refusal))
    return 'perfil'
  if (['arquivo', 'origem', 'grande'].includes(refusal))
    return sent === 'outro' || sent === 'trakt-zip' ? sent : 'letterboxd'
  return null
}

export const isImportForm = within(IMPORT_FORMS)
export const isImportNotice = within(IMPORT_NOTICES)
export const isImportRefusal = within(IMPORT_REFUSALS)
export const isQueueNotice = within(QUEUE_NOTICES)
export const isQueueRefusal = within(QUEUE_REFUSALS)

/** A count of the query: a whole number, or nothing. */
export const countOf = (value: unknown): number | undefined => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^[0-9]+$/.test(value)
        ? Number(value)
        : NaN
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined
}

/** A Nota an import replaced (#274): the film and the Nota before and
 * after, 1 to 10, as her Notas list shows them. */
export type ChangedRating = { title: string; from: number; to: number }

/** The changed Notas in the query: `Maré Baixa (2015)~9~1`, joined by
 * `|`; nothing when none changed. */
export const changesParam = (changes: readonly ChangedRating[] = []) =>
  changes.length === 0
    ? undefined
    : changes
        .map(({ title, from, to }) =>
          [title.replaceAll(/[~|]/g, ' '), from, to].join('~'),
        )
        .join('|')

const NOTE = /^(?:10|[1-9])$/

/** The changed Notas the query names; what does not read is left out. */
export const changesOf = (value: unknown): ChangedRating[] =>
  typeof value !== 'string'
    ? []
    : value.split('|').flatMap((entry) => {
        const [title, from, to] = entry.split('~')
        return title && from && to && NOTE.test(from) && NOTE.test(to)
          ? [{ title, from: Number(from), to: Number(to) }]
          : []
      })

export { IMPORT_NOTICES, IMPORT_REFUSALS, QUEUE_NOTICES, QUEUE_REFUSALS }

export const TRAKT_PATH = '/trakt'
export const TRAKT_CONNECT = '/trakt/conectar'
export const TRAKT_DISCONNECT = '/trakt/desconectar'

const ERRORS = ['login', 'trakt', 'consentimento'] as const
export type TraktError = (typeof ERRORS)[number]
export const isTraktError = (value: unknown): value is TraktError =>
  (ERRORS as readonly unknown[]).includes(value)
