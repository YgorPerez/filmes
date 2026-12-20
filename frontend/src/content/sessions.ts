import { createServerFn } from '@tanstack/react-start'
import {
  isNoteToken,
  noteToken,
  ownerMiddleware,
  pathSlug,
  requireOwner,
} from './owner'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { sessionLinkHeaders, sessionLinkSearch } from './paths'
import { correctionAttendees } from './session-request'

/** What `/sessoes` lists (`sessionList`). A request with no Dono is
 * refused: the page gate does not protect a server function. */
export const readSessions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => value === true)
  .handler(async ({ context, data: pendingOnly }) => {
    requireOwner(context.owner)
    const { appSessionRows } = await import('#/platform/sessions')
    return listedSessions(
      await appSessionRows(context.owner.person),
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
export const readHomeLanding = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const [
      { appHome },
      { appShows, appUnfinishedFilms, appPlaybackFractions },
    ] = await Promise.all([
      import('#/platform/sessions'),
      import('#/platform/film-page'),
    ])
    const [home, shows, unfinished, fractions] = await Promise.all([
      appHome(context.owner),
      appShows(context.owner.person),
      appUnfinishedFilms(context.owner.person),
      appPlaybackFractions(context.owner.person),
    ])
    return { home, shows, unfinished, fractions }
  })

/** Her open Sessões from before today, which Nova Sessão asks about
 * first (#546), and today, to name their day. */
export const readStaleSessions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appStale } = await import('#/platform/sessions')
    return appStale(context.owner.person)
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
    const { appCartazPage } = await import('#/platform/film-page')
    return appCartazPage(data.session, data.note, context.owner.person)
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
    const { appNotes } = await import('#/platform/operations')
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
    const { appSurprise } = await import('#/platform/sessions')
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

// The edit page's server function (#372): apart from `session-request.ts`, which the server's
// `platform/session-edit.ts` imports too.

/** The words of `?filtro=`, each a list filter the Cartaz's acrescentar
 * read (#1221): short and few. */
export const filterWords = (value: unknown): string[] | undefined => {
  const all = (Array.isArray(value) ? value : [value]).filter(
    (word): word is string =>
      typeof word === 'string' && word.trim() !== '' && word.length <= 200,
  )
  return all.length > 0 ? all.slice(0, 10) : undefined
}

/** What `/sessoes/<id>/pedido` shows (`sessionEditPage`); with `?nota=`,
 * filled with the new Session's choices "Continuar nela" kept (#548);
 * with `?filtro=`, the current request and those list filters (#1221). */
export const readSessionEdit = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => ({
    ...sessionPageInput(value),
    filters: filterWords((value as { filters?: unknown } | null)?.filters),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const [{ appSessionEditPage }, { appNewSessionDraft }] = await Promise.all([
      import('#/platform/households'),
      import('#/platform/sessions'),
    ])
    const draft = data.note ? appNewSessionDraft(data.note) : null
    return appSessionEditPage(
      data.session,
      context.owner.person,
      draft?.fields,
      data.filters,
    )
  })

/** What the phone asks the next turn of: the Session, whose turn came
 * before (null at the start), whether she goes again, and who is away. */
type PhoneDealInput = {
  starter?: string
  session: string
  after: string | null
  again: boolean
  away: string[]
  /** Her deck before had no sim: a batch of 5 (#1586). */
  batch: boolean
}

const SLUG = /^[\w-]{1,80}$/u

/** The deal's input, or a refusal: slugs only, a few away. */
function dealInput(value: unknown): PhoneDealInput {
  const v = (value ?? {}) as Record<string, unknown>
  const slug = (x: unknown) => typeof x === 'string' && SLUG.test(x)
  if (typeof v.session !== 'string' || v.session === '')
    throw new Error('session required')
  const away = Array.isArray(v.away) ? v.away.filter(slug).slice(0, 50) : []
  return {
    session: v.session,
    ...(slug(v.starter) && { starter: v.starter as string }),
    after: slug(v.after) ? (v.after as string) : null,
    again: v.again === true,
    away: away as string[],
    batch: v.batch === true,
  }
}

/** The same-phone swipe's next turn of a Session (#1482, #1530), for the
 * logged-in Dono's phone: null when she is not among its Presentes or it
 * is closed. */
export const readPhoneDeal = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(dealInput)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appPhoneDeal } = await import('#/platform/session-votes')
    const { session, ...ask } = data
    return appPhoneDeal(session, context.owner.person, ask)
  })

// The Indicação's check (#1077): which films of the search would not enter, and why ("Veto de Iara a terror"), before
// anyone taps Indicar. The Link da Sessão asks for its chosen Presente; the Cartaz's sheet for the logged-in Dono, in
// one of her open Sessions. The answer is film → why; a film that would enter is not in it.

/** At most this many films per check: one search's. */
const MAX_FILMS = 30

/** The films to check: IMDb ids, each once. */
export const checkFilms = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (id): id is string => typeof id === 'string' && /^tt\d+$/.test(id),
          ),
        ),
      ].slice(0, MAX_FILMS)
    : []

/** The check of the Link da Sessão's search, for its chosen Presente. */
export const readNominateCheck = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const given = (value ?? {}) as Record<string, unknown>
    return { ...sessionLinkSearch(given), filmes: checkFilms(given.filmes) }
  })
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appNominateCheck } = await import('#/platform/session-votes')
    return appNominateCheck(data, data.filmes, context.owner?.person ?? null)
  })

/** The check of the Cartaz's sheet, for the logged-in Dono. */
export const readOwnerNominateCheck = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { sessao, filmes } = (value ?? {}) as Record<string, unknown>
    if (typeof sessao !== 'string' || !/^[\w-]{1,80}$/.test(sessao))
      throw new Error('sessao required')
    return { sessao, filmes: checkFilms(filmes) }
  })
  .handler(async ({ data, context }) => {
    requireOwner(context.owner)
    const { appNominationCheck } = await import('#/platform/session-votes')
    return appNominationCheck(context.owner.person, data.sessao, data.filmes)
  })

/** What a Sessão's Feedback form shows (`feedbackPage`). A request with
 * no Dono is refused: the page gate does not protect a server function. */
export const readFeedbackPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFeedbackPage } = await import('#/platform/sessions')
    return appFeedbackPage(data, context.owner.person)
  })

/** A told Session's form, filled with what was told
 * (`feedbackCorrection`, #344). */
export const readFeedbackCorrection = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: { session: string; attendees?: string[] }) => ({
    session: pathSlug(data.session),
    attendees: correctionAttendees(data.attendees),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFeedbackCorrection } = await import('#/platform/sessions')
    return appFeedbackCorrection(
      data.session,
      context.owner.person,
      data.attendees,
    )
  })

/** The reactions and comments the Catálogo search kept, in the note
 * `/sessoes/<sessao>/contar?nota=` names (`feedbackDraft`). */
const readFeedbackDraft = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(noteToken)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFeedbackDraft } = await import('#/platform/sessions')
    return appFeedbackDraft(data)
  })

/** The draft for the page's loader: none without `?nota=`. */
export const feedbackDraftFor = (token: string | undefined) =>
  token === undefined
    ? Promise.resolve(null)
    : readFeedbackDraft({ data: token })

/** What `/sessoes/<sessao>/contar` shows once the correction (#344) is
 * read: its page in place of the open one, what was told under what the
 * search kept, and the film to mark. A Feedback only Como foi wrote
 * (`partial`, #1074) fills the form the same way, but not as a
 * correction. `correction` is null when not asked
 * for; `'unknown'` or null leaves the open page as it is. */
export function withCorrection<P, D>(
  opened: P,
  kept: D | null,
  correction:
    | {
        page: P
        film: string | null
        draft: D
        upTo?: string
        partial?: true
      }
    | 'unknown'
    | null,
  filme: string | undefined,
) {
  const fix = typeof correction === 'object' ? correction : null
  if (fix === null)
    return {
      page: opened,
      draft: kept,
      noted: kept !== null,
      correcting: false,
    }
  return {
    page: fix.page,
    // What the search kept wins over what was told.
    draft: kept ?? fix.draft,
    noted: kept !== null,
    // Over a Feedback only Como foi wrote, the form tells it, merging
    // (#1074): not a correction.
    correcting: fix.partial !== true,
    ...(fix.partial === true && { merging: true as const }),
    // A film the search picked wins over the one told.
    film: filme ?? fix.film ?? undefined,
    nothing: filme === undefined && fix.film === null,
    // The episode told, for the show told (#523).
    ...(fix.upTo !== undefined && { upTo: fix.upTo }),
  }
}
