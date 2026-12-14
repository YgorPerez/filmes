import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'

type Input = { fields: [string, string][]; search: string; params: string[] }

function validate(input: Input) {
  if (
    typeof input.search !== 'string' ||
    !Array.isArray(input.params) ||
    !input.params.every((p) => typeof p === 'string') ||
    !Array.isArray(input.fields)
  )
    throw new Error('Invalid mutation')
  const fields = new URLSearchParams()
  for (const pair of input.fields) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== 'string' ||
      typeof pair[1] !== 'string'
    )
      throw new Error('Invalid field')
    fields.append(pair[0], pair[1])
  }
  return { fields, search: input.search, params: input.params }
}

function upload(fields: FormData) {
  if (!(fields instanceof FormData)) throw new Error('Expected upload')
  const search = fields.get('_search')
  const params = fields.getAll('_param')
  fields.delete('_search')
  fields.delete('_param')
  if (typeof search !== 'string') throw new Error('Missing search')
  return { fields, search, params: params.filter((p) => typeof p === 'string') }
}

function context(
  data: ReturnType<typeof validate> | ReturnType<typeof upload>,
) {
  const http = getRequest()
  setResponseHeader('Cache-Control', 'private, no-store')
  return {
    http,
    headers: http.headers,
    fields: data.fields,
    search: new URLSearchParams(data.search),
  }
}

function param(value: string | undefined) {
  if (!value || /[/\\\0]/.test(value)) throw new Error('Invalid parameter')
  return value
}

const householdActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveHouseholdAction } = await import('#/platform/households')
    return serveHouseholdAction(context(data), param(data.params[0]))
  })
const householdCollectionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveHouseholdCollection } =
      await import('#/platform/household-collection')
    return serveHouseholdCollection(context(data), param(data.params[0]))
  })
const householdListMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveHouseholdList } = await import('#/platform/household-list')
    return serveHouseholdList(context(data), param(data.params[0]))
  })
const householdDefaultsMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveHouseholdDefaults } =
      await import('#/platform/household-defaults')
    return serveHouseholdDefaults(context(data), param(data.params[0]))
  })
const householdShowsMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveHouseholdShows } = await import('#/platform/household-shows')
    return serveHouseholdShows(context(data), param(data.params[0]))
  })
const householdCreateMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveHouseholdCreate } = await import('#/platform/households')
    return serveHouseholdCreate(context(data))
  })
const quickReactionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveQuickReaction } = await import('#/platform/quick-reaction')
    return serveQuickReaction(
      context(data),
      param(data.params[0]),
      param(data.params[1]),
    )
  })
const quickReactionImportMutation = createServerFn({ method: 'POST' })
  .validator(upload)
  .handler(async ({ data }) => {
    const { serveQuickReactionImport } =
      await import('#/platform/quick-reaction')
    return serveQuickReactionImport(
      context(data),
      param(data.params[0]),
      param(data.params[1]),
    )
  })
const accountDeletionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveAccountDeletion } = await import('#/platform/account-delete')
    return serveAccountDeletion(context(data))
  })
const diaryMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveDiary } = await import('#/platform/diary')
    return serveDiary(context(data))
  })
const feedbackActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveFeedbackAction } = await import('#/platform/feedback')
    return serveFeedbackAction(context(data), param(data.params[0]))
  })
const queueActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveQueueAction } = await import('#/platform/imports')
    return serveQueueAction(context(data))
  })
const filmActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveFilmAction } = await import('#/platform/film-actions')
    return serveFilmAction(context(data), param(data.params[0]))
  })
const rateModeMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveRateMode } = await import('#/platform/gallery-rating')
    return serveRateMode(context(data))
  })
const nominateFromGalleryMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveNominateFromGallery } =
      await import('#/platform/gallery-nominate')
    return serveNominateFromGallery(context(data))
  })
const markSeenMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveMarkSeen } = await import('#/platform/gallery-seen')
    return serveMarkSeen(context(data))
  })
const toggleWatchlistMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveToggleWatchlist } =
      await import('#/platform/gallery-watchlist')
    return serveToggleWatchlist(context(data))
  })
const importActionMutation = createServerFn({ method: 'POST' })
  .validator(upload)
  .handler(async ({ data }) => {
    const { serveImportAction } = await import('#/platform/imports')
    return serveImportAction(context(data), param(data.params[0]))
  })
const setupSkipMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSetupSkip } = await import('#/platform/setup-guide')
    return serveSetupSkip(context(data))
  })
const cloneMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveClone } = await import('#/platform/lists')
    return serveClone(context(data))
  })
const createMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveCreate } = await import('#/platform/lists')
    return serveCreate(context(data))
  })
const removeMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveRemove } = await import('#/platform/lists')
    return serveRemove(context(data))
  })
const saveMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSave } = await import('#/platform/lists')
    return serveSave(context(data))
  })
const choiceSettingsMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveChoiceSettings } = await import('#/platform/choice-settings')
    return serveChoiceSettings(context(data))
  })
const programsMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { servePrograms } = await import('#/platform/programs')
    return servePrograms(context(data))
  })
const restoreMutation = createServerFn({ method: 'POST' })
  .validator(upload)
  .handler(async ({ data }) => {
    const { serveRestore } = await import('#/platform/my-data-restore')
    return serveRestore(context(data))
  })
const moderationActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveModerationAction } = await import('#/platform/moderation')
    return serveModerationAction(context(data))
  })
const rateMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveRate } = await import('#/platform/imports')
    return serveRate(context(data))
  })
const operationsActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveOperationsAction } = await import('#/platform/operations')
    return serveOperationsAction(context(data))
  })
const joinCodeMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveJoinCode } = await import('#/platform/join-code')
    return serveJoinCode(context(data))
  })
const guestJoinMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveGuestJoin } = await import('#/platform/guest-link')
    return serveGuestJoin(context(data))
  })
const guestImportMutation = createServerFn({ method: 'POST' })
  .validator(upload)
  .handler(async ({ data }) => {
    const { serveGuestImport } = await import('#/platform/guest-link')
    return serveGuestImport(context(data))
  })
const nominateMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveNominate } = await import('#/platform/nominate')
    return serveNominate(context(data))
  })
const linkListMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveLinkList } = await import('#/platform/household-list-link')
    return serveLinkList(context(data))
  })
const pairwiseAnswerMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { servePairwiseAnswer } = await import('#/platform/billboard')
    return servePairwiseAnswer(context(data))
  })
const groupPickMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveGroupPick } = await import('#/platform/pairwise')
    return serveGroupPick(context(data))
  })
const linkSagaMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveLinkSaga } = await import('#/platform/link-sagas')
    return serveLinkSaga(context(data))
  })
const linkSeenCheckMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveLinkSeenCheck } = await import('#/platform/seen-check')
    return serveLinkSeenCheck(context(data))
  })
const votesMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveVotes } = await import('#/platform/billboard')
    return serveVotes(context(data))
  })
const profileSwitchMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveProfileSwitch } = await import('#/platform/profile')
    return serveProfileSwitch(context(data))
  })
const showWatchedMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveShowWatched } = await import('#/platform/profile')
    return serveShowWatched(context(data))
  })
const personActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { servePersonAction } = await import('#/platform/people')
    return servePersonAction(context(data), param(data.params[0]))
  })
const claimKeeperActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveClaimKeeperAction } =
      await import('#/platform/claim-link-keeper')
    return serveClaimKeeperAction(context(data), param(data.params[0]))
  })
const stremioFormMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveStremioForm } = await import('#/platform/stremio')
    return serveStremioForm(context(data), param(data.params[0]))
  })
const personCreateMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { servePersonCreate } = await import('#/platform/people')
    return servePersonCreate(context(data))
  })
const reactionsMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveReactions } = await import('#/platform/reactions')
    return serveReactions(context(data))
  })
const ownerSagaMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveOwnerSaga } = await import('#/platform/owner-sagas')
    return serveOwnerSaga(context(data))
  })
const showActionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveShowAction } = await import('#/platform/show-progress')
    return serveShowAction(context(data))
  })
const attendeeEditMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveAttendeeEdit } = await import('#/platform/edit-attendees')
    return serveAttendeeEdit(context(data), param(data.params[0]))
  })
const phoneVotesMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { servePhoneVotes } = await import('#/platform/phone-swipe')
    return servePhoneVotes(context(data), param(data.params[0]))
  })
const sessionDeletionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSessionDeletion } = await import('#/platform/session-delete')
    return serveSessionDeletion(context(data), param(data.params[0]))
  })
const tonightMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveTonight } = await import('#/platform/tonight')
    return serveTonight(context(data), param(data.params[0]))
  })
const sessionEditCountMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSessionEditCount } =
      await import('#/platform/session-edit-count')
    return serveSessionEditCount(context(data), param(data.params[0]))
  })
const sessionEditMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSessionEdit } = await import('#/platform/sessions')
    return serveSessionEdit(context(data), param(data.params[0]))
  })
const pairwiseDecisionMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { servePairwiseDecision } = await import('#/platform/billboard')
    return servePairwiseDecision(context(data), param(data.params[0]))
  })
const reopenMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveReopen } = await import('#/platform/tonight')
    return serveReopen(context(data), param(data.params[0]))
  })
const replyMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveReply } = await import('#/platform/billboard')
    return serveReply(context(data), param(data.params[0]))
  })
const sessionCountMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSessionCount } = await import('#/platform/session-count')
    return serveSessionCount(context(data))
  })
const sessionRequestMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSessionRequest } = await import('#/platform/sessions')
    return serveSessionRequest(context(data))
  })
const sessionPrepareMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveSessionPrepare } = await import('#/platform/sessions')
    return serveSessionPrepare(context(data))
  })
const followMutation = createServerFn({ method: 'POST' })
  .validator(validate)
  .handler(async ({ data }) => {
    const { serveFollow } = await import('#/platform/follows')
    return serveFollow(context(data), param(data.params[0]))
  })

type Options = { signal?: AbortSignal; fetch?: typeof fetch }
type Call<T, R> = (options: Options & { data: T }) => Promise<R>
function submit<R>(call: Call<Input, R>) {
  return (
    form: FormData,
    search: string,
    params: string[],
    options: Options,
  ) => {
    const fields: [string, string][] = []
    for (const [name, value] of form) {
      if (typeof value !== 'string') throw new Error('Unexpected file')
      fields.push([name, value])
    }
    return call({ ...options, data: { fields, params, search } })
  }
}
function multipart<R>(call: Call<FormData, R>) {
  return (
    form: FormData,
    search: string,
    params: string[],
    options: Options,
  ) => {
    form.set('_search', search)
    form.delete('_param')
    for (const p of params) form.append('_param', p)
    return call({ ...options, data: form })
  }
}

const actions = {
  '/casas/:/acao': submit(householdActionMutation),
  '/casas/:/colecao': submit(householdCollectionMutation),
  '/casas/:/lista': submit(householdListMutation),
  '/casas/:/padroes': submit(householdDefaultsMutation),
  '/casas/:/series': submit(householdShowsMutation),
  '/casas/nova/enviar': submit(householdCreateMutation),
  '/como-foi/:/:/enviar': submit(quickReactionMutation),
  '/como-foi/:/:/gosto/enviar': multipart(quickReactionImportMutation),
  '/conta/excluir': submit(accountDeletionMutation),
  '/diario/enviar': submit(diaryMutation),
  '/feedback/:/enviar': submit(feedbackActionMutation),
  '/fila/acao': submit(queueActionMutation),
  '/filme/:/acao': submit(filmActionMutation),
  '/galeria/avaliar/enviar': submit(rateModeMutation),
  '/galeria/indicar': submit(nominateFromGalleryMutation),
  '/galeria/ja-vi': submit(markSeenMutation),
  '/galeria/quero-ver': submit(toggleWatchlistMutation),
  '/importar/:/acao': multipart(importActionMutation),
  '/inicio/pular': submit(setupSkipMutation),
  '/lista/clonar': submit(cloneMutation),
  '/lista/criar': submit(createMutation),
  '/lista/excluir': submit(removeMutation),
  '/lista/salvar': submit(saveMutation),
  '/meu-gosto/como-escolhe/enviar': submit(choiceSettingsMutation),
  '/meu-gosto/programas/enviar': submit(programsMutation),
  '/meus-dados/restaurar': multipart(restoreMutation),
  '/moderacao/acao': submit(moderationActionMutation),
  '/notas/enviar': submit(rateMutation),
  '/operacoes/acao': submit(operationsActionMutation),
  '/participar/codigo': submit(joinCodeMutation),
  '/participar/entrar': submit(guestJoinMutation),
  '/participar/importar/enviar': multipart(guestImportMutation),
  '/participar/indicar/enviar': submit(nominateMutation),
  '/participar/lista': submit(linkListMutation),
  '/participar/perguntas/enviar': submit(pairwiseAnswerMutation),
  '/participar/perguntas/grupos': submit(groupPickMutation),
  '/participar/sagas': submit(linkSagaMutation),
  '/participar/vistos': submit(linkSeenCheckMutation),
  '/participar/votos': submit(votesMutation),
  '/perfil/publico': submit(profileSwitchMutation),
  '/perfil/viu': submit(showWatchedMutation),
  '/pessoas/:/acao': submit(personActionMutation),
  '/pessoas/:/reivindicacao': submit(claimKeeperActionMutation),
  '/pessoas/:/stremio': submit(stremioFormMutation),
  '/pessoas/nova/enviar': submit(personCreateMutation),
  '/reacoes/enviar': submit(reactionsMutation),
  '/sagas/enviar': submit(ownerSagaMutation),
  '/series/marcar': submit(showActionMutation),
  '/sessoes/:/editar-presentes': submit(attendeeEditMutation),
  '/sessoes/:/escolher': submit(phoneVotesMutation),
  '/sessoes/:/excluir': submit(sessionDeletionMutation),
  '/sessoes/:/hoje': submit(tonightMutation),
  '/sessoes/:/pedido/contar': submit(sessionEditCountMutation),
  '/sessoes/:/pedido/enviar': submit(sessionEditMutation),
  '/sessoes/:/perguntas': submit(pairwiseDecisionMutation),
  '/sessoes/:/reabrir': submit(reopenMutation),
  '/sessoes/:/responder': submit(replyMutation),
  '/sessoes/nova/contar': submit(sessionCountMutation),
  '/sessoes/nova/enviar': submit(sessionRequestMutation),
  '/sessoes/nova/preparar': submit(sessionPrepareMutation),
  '/u/:/seguir': submit(followMutation),
}
type Action = keyof typeof actions
function known(key: string): key is Action {
  return Object.hasOwn(actions, key)
}

export function mutate<K extends Action>(
  action: K,
  form: FormData,
  options?: Options,
): ReturnType<(typeof actions)[K]>
export function mutate(
  action: string,
  form: FormData,
  options?: Options,
): Promise<Awaited<ReturnType<(typeof actions)[Action]>>>
export async function mutate(
  action: string,
  form: FormData,
  options: Options = {},
) {
  const { pathname, search } = new URL(action, 'https://app.invalid')
  if (known(pathname)) return actions[pathname](form, search, [], options)
  const parts = pathname.split('/')
  const params = parts
    .splice(2, parts[1] === 'como-foi' ? 2 : 1)
    .map(decodeURIComponent)
  const key = [
    ...parts.slice(0, 2),
    ...params.map(() => ':'),
    ...parts.slice(2),
  ].join('/')
  if (!known(key)) throw new Error('Unknown mutation')
  return actions[key](form, search, params, options)
}
