import { createServerFn } from '@tanstack/react-start'
import {
  setResponseHeaders,
  getRequest,
  setResponseStatus,
} from '@tanstack/react-start/server'
import { profileMiddleware } from './owner'
import {
  sessionLinkHeaders,
  sessionLinkSearch,
  voteSearch,
  type SessionLinkSearch,
} from './paths'
import { nominateSearch } from './catalog-search'
import { isSagaId } from './gallery-search'
import { csvPreviewRequest } from './import-form'
import { input, type Command, submit } from './form-fields'
import { requestContext } from '#/platform/form-post'

// The server functions of the Link da Sessão's public pages: the link itself (#180), the Perguntas par a par (#181),
// the group swipe's deck (#182) and Quem já viu? (#543). Each answers with the link's headers. The link and the deck
// also know the logged-in Dono, if any: only she opens them as the opener (her Cartaz's Votar, #376).

const linkSearch = (value: unknown) =>
  sessionLinkSearch((value ?? {}) as Record<string, unknown>)

/** The link, revalidated (`resolveSessionLink`), or null; without it,
 * whether the link was issued for a Session that closed since; with it,
 * the preview's card. */
export const readSessionLink = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(linkSearch)
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appSessionLink, appClosedSessionLink, appSessionCard } =
      await import('#/platform/film-page')
    const link = await appSessionLink(data, context.owner?.person ?? null)
    return {
      link,
      closed: link === null ? await appClosedSessionLink(data) : null,
      // Its preview's card (#1997), with the card's own key.
      card: link === null ? null : await appSessionCard(link.session),
    }
  })

/** The chosen Presente's Quem já viu? (#543), apart from the link (#1059):
 * a Recomendação of its own, which her films page does not wait for. */
export const readLinkSeenCheck = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(linkSearch)
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appSessionLink } = await import('#/platform/film-page')
    const link = await appSessionLink(data, context.owner?.person ?? null)
    if (!link) return null
    const { appSeenCheckOfLink } = await import('#/platform/session-votes')
    return appSeenCheckOfLink(link)
  })

/** The next pair for the chosen Presente (`pairwisePage`), or null. */
export const readPairwise = createServerFn({ method: 'GET' })
  .validator(linkSearch)
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appPairwisePage } = await import('#/platform/film-page')
    return appPairwisePage(data)
  })

/** The deck's search: the link's, and the films her sim missed. */
const deckSearch = (value: unknown) => ({
  ...linkSearch(value),
  fora: voteSearch((value ?? {}) as Record<string, unknown>).fora,
})

/** The chosen Presente finished or skipped the swipe's tutorial (#1341):
 * it never shows again, on any device or Session. */
export const markSwipeTutorial = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .validator(linkSearch)
  .handler(async ({ data, context }) => {
    const { appSwipeTutorialDone } = await import('#/platform/film-page')
    return appSwipeTutorialDone(data, context.owner?.person ?? null)
  })

/** The group swipe's deck for the chosen Presente (`voteDeck`), or null. */
export const readVoteDeck = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(deckSearch)
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appVoteDeck } = await import('#/platform/film-page')
    return appVoteDeck(data, context.owner?.person ?? null)
  })

/** Her não, saved the moment she taps it, or taken back by Desfazer
 * (#1586). */
export const saveVoteNo = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const data = (value ?? {}) as Record<string, unknown>
    return {
      ...linkSearch(data),
      film: typeof data.film === 'string' ? data.film : '',
      undo: data.undo === true,
    }
  })
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appVoteNo } = await import('#/platform/film-page')
    const { film, undo, ...search } = data
    return appVoteNo(search, film, undo, context.owner?.person ?? null)
  })

/** Her next batch (#1586): her deck once the redos of her nãos ran. */
export const readVoteBatch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(linkSearch)
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appVoteBatch } = await import('#/platform/film-page')
    return appVoteBatch(data, context.owner?.person ?? null)
  })

/** The Indicação's film search for the chosen Presente (#506), or null. */
export const readNominateSearch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) =>
    nominateSearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appNominateAnswer } = await import('#/platform/session-votes')
    return appNominateAnswer(data, context.owner?.person ?? null)
  })

// The server functions of the guest's "Traga o seu gosto" on the Link da Sessão (#1490): the mapped CSV's preview and
// the Sagas. Each checks the link and that it chose a guest of the Session, and answers with the link's headers.

const linkOf = (value: unknown) =>
  sessionLinkSearch(
    ((value ?? {}) as { link?: Record<string, unknown> }).link ?? {},
  )

/** A mapped CSV's preview for the guest (#645): nothing written. A POST,
 * for the file's text. */
export const previewGuestCsv = createServerFn({ method: 'POST' })
  .validator((value: unknown) => ({
    ...csvPreviewRequest(value),
    link: linkOf(value),
  }))
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appGuestCsvPreview } = await import('#/platform/imports')
    return appGuestCsvPreview(data)
  })

/** The best-known Sagas, or those whose name has `query`. */
export const readGuestSagas = createServerFn({ method: 'GET' })
  .validator((value: unknown) => {
    const query = ((value ?? {}) as { query?: unknown }).query
    return {
      link: linkOf(value),
      query: typeof query === 'string' && query.trim() !== '' ? query : null,
    }
  })
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appLinkSagaCards } = await import('#/platform/push')
    return appLinkSagaCards(data.link, data.query)
  })

/** One Saga's films, with what the guest has seen. */
export const readGuestSagaFilms = createServerFn({ method: 'GET' })
  .validator((value: unknown) => {
    const saga = ((value ?? {}) as { saga?: unknown }).saga
    if (!isSagaId(saga)) throw new Error('saga required')
    return { link: linkOf(value), saga }
  })
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appLinkSagaFilms } = await import('#/platform/push')
    return appLinkSagaFilms(data.link, data.saga)
  })

export const joinCodeInput = input({ code: 'codigo' })
export type JoinCodeCommand = Command<ReturnType<typeof joinCodeInput.read>>

export const guestJoinInput = input({
  session: 'sessao',
  token: 'chave',
  name: 'nome',
})
export type GuestJoinCommand = Command<ReturnType<typeof guestJoinInput.read>>

const nominateInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  film: 'filme',
})
export type NominateCommand = Command<ReturnType<typeof nominateInput.read>>

const pairwiseAnswerInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  first: 'a',
  second: 'b',
  choice: 'escolha',
})
export type PairwiseAnswerCommand = Command<
  ReturnType<typeof pairwiseAnswerInput.read>
>

const groupPickInput = input(
  { session: 'sessao', token: 'chave', person: 'presente', action: 'acao' },
  { groups: 'grupo' },
)
export type GroupPickCommand = Command<ReturnType<typeof groupPickInput.read>>

export const votesInput = input(
  { version: 'versao', request: 'pedido' },
  {
    moods: 'pedir-clima',
    yes: 'sim',
    no: 'nao',
    love: 'gosteimuito',
    ratedLike: 'nota7',
    ratedDislike: 'nota4',
    hate: 'odiei',
    liked: 'gostei',
    disliked: 'naogostei',
    never: 'nuncamais',
    rewatch: 'reveria',
    deck: 'deck',
  },
)
export type VotesCommand = Command<ReturnType<typeof votesInput.read>> & {
  search: SessionLinkSearch
}

const joinCodeMutation = createServerFn({ method: 'POST' })
  .validator(joinCodeInput.decode)
  .handler(async ({ data }) => {
    const { serveJoinCode } = await import('#/platform/push')
    return serveJoinCode({ ...requestContext(), data })
  })
export const joinCodeSubmit = submit(joinCodeMutation, joinCodeInput.read)

const guestJoinMutation = createServerFn({ method: 'POST' })
  .validator(guestJoinInput.decode)
  .handler(async ({ data }) => {
    const { serveGuestJoin } = await import('#/platform/imports')
    return serveGuestJoin({ ...requestContext(), data })
  })
export const guestJoinSubmit = submit(guestJoinMutation, guestJoinInput.read)

const nominateMutation = createServerFn({ method: 'POST' })
  .validator(nominateInput.decode)
  .handler(async ({ data }) => {
    const { serveNominate } = await import('#/platform/session-votes')
    return serveNominate({ ...requestContext(), data })
  })
export const nominateSubmit = submit(nominateMutation, nominateInput.read)

const pairwiseAnswerMutation = createServerFn({ method: 'POST' })
  .validator(pairwiseAnswerInput.decode)
  .handler(async ({ data }) => {
    const { servePairwiseAnswer } = await import('#/platform/film-page')
    return servePairwiseAnswer({ ...requestContext(), data })
  })
export const pairwiseAnswerSubmit = submit(
  pairwiseAnswerMutation,
  pairwiseAnswerInput.read,
)

const groupPickMutation = createServerFn({ method: 'POST' })
  .validator(groupPickInput.decode)
  .handler(async ({ data }) => {
    const { serveGroupPick } = await import('#/platform/session-votes')
    return serveGroupPick({ ...requestContext(), data })
  })
export const groupPickSubmit = submit(groupPickMutation, groupPickInput.read)

const votesMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: SessionLinkSearch
      input: ReturnType<typeof votesInput.read>
    }) => ({
      search: sessionLinkSearch(data.search),
      input: votesInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveVotes } = await import('#/platform/film-page')
    return serveVotes({
      ...requestContext(),
      data: data.input,
      search: data.search,
    })
  })
export const votesSubmit = submit(votesMutation, (form, url) => ({
  search: sessionLinkSearch(Object.fromEntries(url.searchParams)),
  input: votesInput.read(form),
}))

// The Como foi page's server function (#581): the link, checked, with the Session link's headers (no cache, no
// referrer, no index).

const quickReactionInput = (data: {
  session: string
  person: string
  chave?: string
}) => ({
  session: String(data.session),
  person: String(data.person),
  chave: typeof data.chave === 'string' ? data.chave : '',
})

/** What the Como foi page shows (`quickReactionPage`). */
export const readQuickReaction = createServerFn({ method: 'GET' })
  .validator(quickReactionInput)
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appQuickReactionPage } = await import('#/platform/imports')
    const view = await appQuickReactionPage(data)
    // A refused or expired key is gone for good: 410, with the same page
    // (#939). Only the page's own load sets the status; a server
    // function's serialized answer has none of its own.
    if (
      view.state === 'expired' &&
      new URL(getRequest().url).pathname.startsWith('/como-foi/')
    )
      setResponseStatus(410)
    return view
  })

/** Whether Como foi's Trazer gosto opens for her (`quickReactionTaste`,
 * #1356): a guest of the Session; a refused key is gone, 410. And whether
 * Trakt is turned off (#4193). */
export const readQuickReactionTaste = createServerFn({ method: 'GET' })
  .validator(quickReactionInput)
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const [{ appQuickReactionTaste }, { serviceOff }] = await Promise.all([
      import('#/platform/imports'),
      import('#/platform/connected-service'),
    ])
    const taste = await appQuickReactionTaste(data)
    if (
      taste === 'expired' &&
      new URL(getRequest().url).pathname.startsWith('/como-foi/')
    )
      setResponseStatus(410)
    return { taste, traktOff: serviceOff('trakt') }
  })
