import { createServerFn } from '@tanstack/react-start'
import { isNoteToken } from './billboard-reply'
import { SESSION_PARAMS, listStateOf } from './list-filter-params'
import { noteToken, ownerMiddleware, pathSlug, requireOwner } from './owner'

/** What `/sessoes` lists (`sessionList`). A request with no Dono is
 * refused: the page gate does not protect a server function. */
export const readSessions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => value === true)
  .handler(async ({ context, data: pendingOnly }) => {
    requireOwner(context.owner)
    const { appSessionList } = await import('#/platform/sessions')
    return listedSessions(
      await appSessionList(context.owner.person),
      pendingOnly,
    )
  })

/** The Sessions `/sessoes` lists. "Para contar": the open ones, which
 * still wait for their Feedback. */
export const listedSessions = <S extends { open: boolean }>(
  sessions: S[] | null,
  pendingOnly: boolean,
): S[] | null =>
  pendingOnly ? (sessions?.filter((session) => session.open) ?? null) : sessions

/** A Session that was already told, among `sessions`: what they saw
 * (#272). Undefined when `id` is not one. */
export function toldSession(
  sessions:
    | readonly {
        id: string
        open: boolean
        chosen: { title: string | null } | null
        attendees: readonly { owner: boolean }[]
      }[]
    | null,
  id: string,
): { title: string | null; outside?: true; mine: boolean } | undefined {
  const told = sessions?.find((s) => s.id === id && !s.open)
  return (
    told && {
      title: told.chosen?.title ?? null,
      // They saw a film the Catálogo does not have (#1034).
      ...(told.chosen !== null &&
        told.chosen.title === null && { outside: true as const }),
      // The Dono looking was there: she may correct it (#344).
      mine: told.attendees.some((a) => a.owner),
    }
  )
}

/** What `/` shows (`homeData`): the setup guide, the latest Sessão and the
 * MCP address. A request with no Dono is refused, as above. */
export const readHome = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appHome } = await import('#/platform/setup-guide')
    return appHome(context.owner)
  })

/** Her open Sessões from before today, which Nova Sessão asks about
 * first (#546), and today, to name their day. */
export const readStaleSessions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appStale } = await import('#/platform/setup-guide')
    return appStale(context.owner.person)
  })

/** How many Candidatos the filter sheet of Nova Sessão and Editar o
 * pedido leaves (#989), for its button as she taps: `query` are the
 * sheet's fields (`SESSION_PARAMS`), `tipo` is `serie` for Séries de TV. */
export const readSessionFilterCount = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { query, tipo } = (value ?? {}) as {
      query?: unknown
      tipo?: unknown
    }
    const fields =
      typeof query === 'object' && query !== null
        ? (query as Record<string, unknown>)
        : {}
    return {
      state: listStateOf(fields, SESSION_PARAMS),
      ...(tipo === 'serie' && { kind: 'show' as const }),
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appSessionFilterCount } = await import('#/platform/sessions')
    return appSessionFilterCount(context.owner.person, data.state, data.kind)
  })

/** What the "Nova Sessão" form offers (`requestOptions`). */
export const readRequestOptions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appRequestOptions } = await import('#/platform/sessions')
    return appRequestOptions(context.owner.person)
  })

/** Nova Sessão as "Ler" left it, in the note `/sessoes/nova?nota=` names
 * (`newSessionDraft`). */
const readNewSessionDraft = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(noteToken)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appNewSessionDraft } = await import('#/platform/sessions')
    return appNewSessionDraft(data)
  })

/** Nova Sessão as Sessão `id` was asked (`repeatDraft`): the home's
 * "Pedir de novo". */
const readRepeatDraft = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRepeatDraft } = await import('#/platform/sessions')
    return appRepeatDraft(data, context.owner.person)
  })

/** Nova Sessão filled from the Casa `slug` (`householdDraft`): the Casa
 * page's "Abrir uma Sessão pela Casa" (#973). */
const readHouseholdDraft = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdDraft } = await import('#/platform/sessions')
    return appHouseholdDraft(data, context.owner.person)
  })

/** The draft for a page's loader: the note of `?nota=`, else the Sessão
 * of `?repetir=`, else the Casa of `?casa=`, else none. */
export const draftFor = (
  token: string | undefined,
  repeat?: string,
  household?: string,
) =>
  token !== undefined
    ? readNewSessionDraft({ data: token })
    : repeat !== undefined
      ? readRepeatDraft({ data: repeat })
      : household !== undefined
        ? readHouseholdDraft({ data: household })
        : Promise.resolve(null)

/** What `/sessoes/<id>` shows (`cartazPage`): the Session, its Cartaz,
 * and the note `nota` names (warnings, the acrescentar). */
export const readSessionPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(sessionPageInput)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appCartazPage } = await import('#/platform/billboard')
    return appCartazPage(data.session, data.note, context.owner.person)
  })

/** Quem já viu? of the Session (#543), apart from its page (#1059): a
 * Recomendação of its own, which the page does not wait for. */
export const readSessionSeenCheck = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appSessionSeenCheck } = await import('#/platform/billboard')
    return appSessionSeenCheck(data, context.owner.person)
  })

/** What a reply or a form left for the Session's page under `?nota=`
 * (`Notes`): its warnings, the acrescentar and what the reading made of
 * it; null once the process forgot it. Apart from the page, so a post
 * that lands on the page it was on only reads this (#1041). */
export const readSessionNote = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(noteToken)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appNotes } = await import('#/platform/notes')
    const note = appNotes().recall(data)
    return note
      ? {
          warnings: note.warnings,
          addition: note.addition,
          ...(note.reading && { reading: note.reading }),
        }
      : null
  })

/** Surpreenda-me (#652): a film drawn from the open Session's list for
 * the logged-in Dono, without the films of `after`. */
export const readSurprise = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(surpriseInput)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appSurprise } = await import('#/platform/surprise')
    return appSurprise(data.session, data.after, context.owner.person)
  })

/** `readSurprise`'s input: the Session's slug and the IMDb ids drawn
 * before. */
export function surpriseInput(value: unknown) {
  const { session, after } = (value ?? {}) as Record<string, unknown>
  return { session: pathSlug(session), after: surpriseParam(after) ?? [] }
}

/** The address's `surpresa`: `sim` for the first draw, or the films drawn
 * so far, comma-separated. Undefined for anything else. */
export function surpriseParam(value: unknown): string[] | undefined {
  if (value === 'sim') return []
  if (typeof value !== 'string' || value.length > 2000) return undefined
  const films = value.split(',')
  return films.every((film) => /^tt\d+$/u.test(film)) ? films : undefined
}

/** `readSessionPage`'s input: the Session's slug and, when it is one, the
 * note's token. */
export function sessionPageInput(value: unknown) {
  const { session, note } = (value ?? {}) as Record<string, unknown>
  return {
    session: pathSlug(session),
    note: isNoteToken(note) ? note : undefined,
  }
}
