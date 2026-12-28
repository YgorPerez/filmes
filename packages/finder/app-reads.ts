// The page limit on what the app reads (#3170): one place, for the pages, their lists and what they read once open.
import { isOnline } from './connection.ts'
import { readPage } from './page-read.ts'

/** What the app asks the server to draw a page; the ones with a test are a
 * change too. */
const READS: Readonly<
  Record<string, true | ((body: Record<string, unknown>) => boolean)>
> = {
  perfis: true,
  prateleiras: true,
  // A group's home made ahead is no page she waits for (#4869).
  sessao: (body) => !body.prepare,
  // The trailer of a card is asked once, whatever comes (#4004).
  titulo: (body) => body.part !== 'trailer',
  episodios: true,
  explorar: true,
  'para-ver': true,
  buscar: true,
  estatisticas: true,
  perfil: true,
  lista: true,
  sessoes: true,
  // Followed every few seconds from then on: the next question is the repeat.
  'sessao-ler': (body) => !body.revision,
  diario: (body) => !body.entry,
  // `favorites` saves the four of them (#3197).
  gosto: (body) => !body.action && !body.favorites,
  conta: (body) => body.op === 'ler',
  pessoal: (body) => body.op === 'ler',
  amigos: (body) => body.op === 'ler',
  'meu-perfil': (body) => body.action === 'open',
  administrar: (body) => body.action === 'home',
}

/** Whether `action` is a page's read, and not a change she makes, a play or
 * a Download. */
export function isPageRead(action: string, body: Record<string, unknown> = {}) {
  const read = Object.hasOwn(READS, action) && READS[action]
  return typeof read === 'function' ? read(body) : !!read
}

/** Whether a failure of the device's network may be a passing one: with no
 * connection, asking again only waits longer. */
const passing = (error: unknown) =>
  error instanceof Object &&
  'code' in error &&
  error.code === 'offline' &&
  isOnline()

type Body = Record<string, unknown>
/** `request`, with each page's read inside the limit. */
export const limited =
  (request: (action: string, body?: Body) => Promise<unknown>) =>
  (action: string, body?: Body) =>
    isPageRead(action, body)
      ? readPage(() => request(action, body), passing)
      : request(action, body)
