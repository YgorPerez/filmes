import { createServerFn } from '@tanstack/react-start'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { csvPreviewRequest } from './import-action'
import { isSagaId } from './sagas'
import {
  sessionLinkHeaders,
  sessionLinkSearch,
  type SessionLinkSearch,
} from './session-link-address'
import { input, type Command, submit } from './mutation-call'
import { requestContext } from './mutation-context'

// The server functions of the guest's "Traga o seu gosto" on the Link da
// Sessão (#1490): the mapped CSV's preview and the Sagas. Each checks the
// link and that it chose a guest of the Session, and answers with the
// link's headers.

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
    const { appLinkSagaCards } = await import('#/platform/join-code')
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
    const { appLinkSagaFilms } = await import('#/platform/join-code')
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
    const { serveJoinCode } = await import('#/platform/join-code')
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
    const { serveNominate } = await import('#/platform/nominate')
    return serveNominate({ ...requestContext(), data })
  })
export const nominateSubmit = submit(nominateMutation, nominateInput.read)

const pairwiseAnswerMutation = createServerFn({ method: 'POST' })
  .validator(pairwiseAnswerInput.decode)
  .handler(async ({ data }) => {
    const { servePairwiseAnswer } = await import('#/platform/billboard')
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
    const { serveVotes } = await import('#/platform/billboard')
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
