import { createServerFn } from '@tanstack/react-start'
import { submit, input, type Command, routeInput, segment } from './form-fields'
import { requestContext, parameter } from '#/platform/form-post'

type Operation =
  | { kind: 'evaluate'; grid: boolean }
  | { kind: 'push' }
  | { kind: 'replay' }

function operationOf(form: FormData): Operation | null {
  switch (form.get('acao')) {
    case 'avaliar':
      return { kind: 'evaluate', grid: form.get('grade') === 'sim' }
    case 'enviar':
      return { kind: 'push' }
    case 'repetir':
      return { kind: 'replay' }
    default:
      return null
  }
}

export function operation(data: Operation | null): Operation | null {
  if (data?.kind === 'evaluate' && typeof data.grid === 'boolean')
    return { kind: 'evaluate', grid: data.grid }
  if (data?.kind === 'push' || data?.kind === 'replay')
    return { kind: data.kind }
  return null
}

const operationsActionMutation = createServerFn({ method: 'POST' })
  .validator(operation)
  .handler(async ({ data }) => {
    const { serveOperationsAction } = await import('#/platform/operations')
    return serveOperationsAction({ ...requestContext(), action: data })
  })
export const operationsActionSubmit = submit(
  operationsActionMutation,
  operationOf,
)

const attendeeEditInput = input({ told: 'contada' }, { attendees: 'presentes' })
export type AttendeeEditCommand = Command<
  ReturnType<typeof attendeeEditInput.read>
>

const sessionDeletionInput = input({ mode: 'modo', back: 'voltar' })
export type SessionDeletionCommand = Command<
  ReturnType<typeof sessionDeletionInput.read>
>

export const requestInput = input(
  {
    request: 'pedido',
    household: 'casa',
    rule: 'regra',
    step: 'passo',
    readSentence: 'pedido-lido',
    note: 'nota',
    search: 'buscar',
    key: 'tecla',
    addPerson: 'acrescentar-pessoa',
    newPerson: 'pessoa-nova',
    read: 'ler',
    preset: 'programa',
    useHousehold: 'usar-casa',
    continueIn: 'continuar',
    saveProgram: 'salvar-programa',
    programName: 'programa-nome',
  },
  { attendees: 'presentes', moods: 'climas' },
  'filters',
)
export type RequestCommand = Command<ReturnType<typeof requestInput.read>>

const reopenInput = input({})
export type ReopenCommand = Command<ReturnType<typeof reopenInput.read>>

const attendeeEditMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', attendeeEditInput))
  .handler(async ({ data }) => {
    const { serveAttendeeEdit } = await import('#/platform/sessions')
    return serveAttendeeEdit(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const attendeeEditSubmit = submit(attendeeEditMutation, (form, url) => ({
  session: segment(url, 2),
  input: attendeeEditInput.read(form),
}))

const sessionDeletionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', sessionDeletionInput))
  .handler(async ({ data }) => {
    const { serveSessionDeletion } = await import('#/platform/sessions')
    return serveSessionDeletion(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const sessionDeletionSubmit = submit(
  sessionDeletionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: sessionDeletionInput.read(form),
  }),
)

const sessionEditCountMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', requestInput))
  .handler(async ({ data }) => {
    const { serveSessionEditCount } = await import('#/platform/sessions')
    return serveSessionEditCount(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const sessionEditCountSubmit = submit(
  sessionEditCountMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: requestInput.read(form),
  }),
)

const sessionEditMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', requestInput))
  .handler(async ({ data }) => {
    const { serveSessionEdit } = await import('#/platform/sessions')
    return serveSessionEdit(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const sessionEditSubmit = submit(sessionEditMutation, (form, url) => ({
  session: segment(url, 2),
  input: requestInput.read(form),
}))

const reopenMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', reopenInput))
  .handler(async ({ data }) => {
    const { serveReopen } = await import('#/platform/sessions')
    return serveReopen(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const reopenSubmit = submit(reopenMutation, (form, url) => ({
  session: segment(url, 2),
  input: reopenInput.read(form),
}))

const sessionCountMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.decode)
  .handler(async ({ data }) => {
    const { serveSessionCount } = await import('#/platform/sessions')
    return serveSessionCount({ ...requestContext(), data })
  })
export const sessionCountSubmit = submit(
  sessionCountMutation,
  requestInput.read,
)

const sessionRequestMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.decode)
  .handler(async ({ data }) => {
    const { serveSessionRequest } = await import('#/platform/sessions')
    return serveSessionRequest({ ...requestContext(), data })
  })
export const sessionRequestSubmit = submit(
  sessionRequestMutation,
  requestInput.read,
)

const sessionPrepareMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.decode)
  .handler(async ({ data }) => {
    const { serveSessionPrepare } = await import('#/platform/sessions')
    return serveSessionPrepare({ ...requestContext(), data })
  })
export const sessionPrepareSubmit = submit(
  sessionPrepareMutation,
  requestInput.read,
)

export const quickReactionInput = input({ token: 'chave', rating: 'nota' })
export type QuickReactionCommand = Command<
  ReturnType<typeof quickReactionInput.read>
>

export const feedbackActionInput = input(
  {
    search: 'busca',
    correct: 'corrigir',
    film: 'filme',
  },
  { attendees: 'presentes' },
  'responses',
)
export type FeedbackActionCommand = Command<
  ReturnType<typeof feedbackActionInput.read>
>

export const phoneVotesInput = input(
  {
    person: 'presente',
    undo: 'desfazer',
    request: 'pedido',
    shared: 'compartilhada',
    rated: 'notas',
  },
  {
    moods: 'pedir-clima',
    yes: 'sim',
    want: 'quero',
    willing: 'topo',
    no: 'nao',
    love: 'gosteimuito',
    hate: 'odiei',
    like: 'gostei',
    dislike: 'naogostei',
    never: 'nuncamais',
    rewatch: 'reveria',
    deck: 'deck',
  },
)
export type PhoneVotesCommand = Command<ReturnType<typeof phoneVotesInput.read>>

const tonightInput = input({ film: 'filme' })
export type TonightCommand = Command<ReturnType<typeof tonightInput.read>>

const pairwiseDecisionInput = input({
  person: 'presente',
  decision: 'decisao',
})
export type PairwiseDecisionCommand = Command<
  ReturnType<typeof pairwiseDecisionInput.read>
>

export const replyInput = input({
  text: 'texto',
  addition: 'acrescentar',
  confirmed: 'confirmar',
})
export type ReplyCommand = Command<ReturnType<typeof replyInput.read>>

const quickReactionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      person: string
      input: ReturnType<typeof quickReactionInput.read>
    }) => ({
      session: data.session,
      person: data.person,
      input: quickReactionInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveQuickReaction } = await import('#/platform/imports')
    return serveQuickReaction(
      { ...requestContext(), data: data.input },
      parameter(data.session),
      parameter(data.person),
    )
  })
export const quickReactionSubmit = submit(
  quickReactionMutation,
  (form, url) => ({
    session: segment(url, 2),
    person: segment(url, 3),
    input: quickReactionInput.read(form),
  }),
)

const feedbackActionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', feedbackActionInput))
  .handler(async ({ data }) => {
    const { serveFeedbackAction } = await import('#/platform/sessions')
    return serveFeedbackAction(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const feedbackActionSubmit = submit(
  feedbackActionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: feedbackActionInput.read(form),
  }),
)

export const phoneVotesMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', phoneVotesInput))
  .handler(async ({ data }) => {
    const { servePhoneVotes } = await import('#/platform/session-votes')
    return servePhoneVotes(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const tonightMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', tonightInput))
  .handler(async ({ data }) => {
    const { serveTonight } = await import('#/platform/sessions')
    return serveTonight(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const tonightSubmit = submit(tonightMutation, (form, url) => ({
  session: segment(url, 2),
  input: tonightInput.read(form),
}))

const pairwiseDecisionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', pairwiseDecisionInput))
  .handler(async ({ data }) => {
    const { servePairwiseDecision } = await import('#/platform/film-page')
    return servePairwiseDecision(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const pairwiseDecisionSubmit = submit(
  pairwiseDecisionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: pairwiseDecisionInput.read(form),
  }),
)

const replyMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', replyInput))
  .handler(async ({ data }) => {
    const { serveReply } = await import('#/platform/film-page')
    return serveReply(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const replySubmit = submit(replyMutation, (form, url) => ({
  session: segment(url, 2),
  input: replyInput.read(form),
}))

type PlaybackToggle = { household: string; enabled: boolean } | null

/** The switch's fields: `casa` and `liberar` (`sim` or `nao`). */
function playbackToggleOf(form: FormData): PlaybackToggle {
  const household = form.get('casa')
  const enabled = form.get('liberar')
  return typeof household === 'string' &&
    (enabled === 'sim' || enabled === 'nao')
    ? { household, enabled: enabled === 'sim' }
    : null
}

const playbackToggleMutation = createServerFn({ method: 'POST' })
  .validator((data: PlaybackToggle) =>
    data &&
    typeof data.household === 'string' &&
    typeof data.enabled === 'boolean'
      ? { household: data.household, enabled: data.enabled }
      : null,
  )
  .handler(async ({ data }) => {
    const { servePlaybackToggle } = await import('#/platform/operations')
    return servePlaybackToggle({ ...requestContext(), toggle: data })
  })

/** Where Operações' switch of a Casa's playback posts (#2610). */
export const PLAYBACK_TOGGLE_PATH = '/operacoes/reproducao'
export const playbackToggleSubmit = submit(
  playbackToggleMutation,
  playbackToggleOf,
)
