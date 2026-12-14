import { within } from './form-fields'
import { createMiddleware, createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'

// What the Cartaz's reply route says back to the Session's page, in its
// query: what happened (`feito`), why not (`erro`), and the note of the
// warnings and the acrescentar (`nota`). Client-safe.

/** `aberta`: the form opened the Session; `regerada`: a reply took films
 * off or brought an acrescentar, and the Recomendação was redone;
 * `anotada`: only stars and comments, kept in the Session;
 * `perguntas-gravadas` and `perguntas-descartadas`: the Dono's decision on
 * a Presente's Perguntas par a par (#181); `contada`: the Feedback was
 * recorded and the Sessão closed; `corrigida`: a told Sessão's Feedback
 * was replaced (#344); `hoje`: a Dono confirmed tonight's film (#398);
 * `ja-contada`: her Contar came after another Dono's and was refused, and
 * the Cartaz says who told it (#1287); `reaberta`: a Dono undid tonight's
 * film, and the Votos are open again (#1511). */
const SESSION_NOTICES = [
  'aberta',
  'regerada',
  'anotada',
  'perguntas-gravadas',
  'perguntas-descartadas',
  'contada',
  'corrigida',
  'hoje',
  'ja-contada',
  'reaberta',
] as const
export type SessionNotice = (typeof SESSION_NOTICES)[number]
export const isSessionNotice = within(SESSION_NOTICES)

const REPLY_REFUSALS = [
  'nada',
  // The acrescentar has words the reading did not take (`palavra`, one
  // per run): nothing was recorded until the Dono sends it as it is.
  'leitura',
  'texto',
  'fechada',
  'regerar',
  // Hoje é este (#398): the film is no longer on the list, or whoever
  // confirms is no Dono among the Presentes.
  'hoje',
  'hoje-presente',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type ReplyRefusal = (typeof REPLY_REFUSALS)[number]
export const isReplyRefusal = within(REPLY_REFUSALS)

/** A note's token: what `rememberNote` gave. */
export const isNoteToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,64}$/.test(value)

/** The request-scoped Owner: whoever is logged in, looked up again on each
 * request (`platform/auth.ts`). A server function that acts as the Dono
 * takes it from `context.owner` and refuses when it is null:
 *
 *   createServerFn().middleware([ownerMiddleware]).handler(({ context }) => …)
 *
 * The import is inside the handler, so the browser bundle never sees
 * `node:sqlite` nor filmes-dados. */
export const ownerMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    const { currentOwner } = await import('#/platform/auth')
    setResponseHeader('Cache-Control', 'private, no-store')
    return next({ context: { owner: await currentOwner(getRequest()) } })
  },
)

/** What the pages may know of the Dono: the name, her Pessoa (Meu gosto),
 * whether admin, and the Google e-mail she entered with, which her account
 * menu shows her (#268). The session stays on the server. */
const readOwner = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(({ context }) => ownerView(context.owner))

/** Who is logged in, in the router's TanStack Query client (#995): the
 * server reads it for the page it renders and hands it over with the page;
 * in the browser each navigation takes it from there at once instead of
 * waiting for the server, and reads it again behind the page when it is
 * older than `staleTime`. A post drops it (`useMutationSubmit`), since it may
 * have changed the name; logging in or out loads a whole page. */
export const ownerQuery = {
  queryKey: ['owner'] as const,
  queryFn: () => readOwner(),
  staleTime: 5 * 60_000,
  revalidateIfStale: true,
}

/** `readOwner`'s answer: the Dono's public fields, or null without one. */
export const ownerView = (
  owner: { name: string; person: string; admin: boolean; email: string } | null,
) =>
  owner
    ? {
        name: owner.name,
        person: owner.person,
        admin: owner.admin,
        email: owner.email,
      }
    : null

/** A server function that acts as the Dono stops here without one: the
 * page gate does not protect a server function. */
export function requireOwner<O>(owner: O | null): asserts owner is O {
  if (owner === null) throw new Error('Dono required')
}

/** The slug a Dono page names in its path (a Pessoa, a Session): a
 * non-empty string, or the server function refuses the call. */
export function pathSlug(value: unknown): string {
  if (typeof value !== 'string' || value === '')
    throw new Error('slug required')
  return value
}

/** The token of the note a Dono page names (`?nota=`): the server
 * function refuses anything else. */
export function noteToken(value: unknown): string {
  if (!isNoteToken(value)) throw new Error('note token required')
  return value
}

/** As `requireOwner`, for the admin screens: a Dono without `admin: true`
 * is refused too. */
export function requireAdmin<O extends { admin: boolean }>(
  owner: O | null,
): asserts owner is O {
  requireOwner(owner)
  if (!owner.admin) throw new Error('admin required')
}
