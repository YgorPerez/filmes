import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit, segment } from './mutation-call'
import { context, parameter } from './mutation-context'

const diaryInput = input({
  action: 'acao',
  day: 'data',
  film: 'filme',
  id: 'id',
  unknownDay: 'nao-lembro',
  rating: 'nota',
  page: 'pagina',
  review: 'resenha',
  rewatched: 'revisao',
  spoiler: 'spoiler',
  visibility: 'visibilidade',
})
const diaryMutation = createServerFn({ method: 'POST' })
  .validator(diaryInput.validate)
  .handler(async ({ data }) => {
    const { serveDiary } = await import('#/platform/diary')
    return serveDiary(context(data))
  })
export const diarySubmit = submit(diaryMutation, diaryInput.read)

const moderationActionInput = input({
  action: 'acao',
  target: 'alvo',
  report: 'denuncia',
  reason: 'motivo',
  profile: 'perfil',
  text: 'texto',
  back: 'voltar',
})
const moderationActionMutation = createServerFn({ method: 'POST' })
  .validator(moderationActionInput.validate)
  .handler(async ({ data }) => {
    const { serveModerationAction } = await import('#/platform/moderation')
    return serveModerationAction(context(data))
  })
export const moderationActionSubmit = submit(
  moderationActionMutation,
  moderationActionInput.read,
)

const profileSwitchInput = input({ publicProfile: 'publico' })
const profileSwitchMutation = createServerFn({ method: 'POST' })
  .validator(profileSwitchInput.validate)
  .handler(async ({ data }) => {
    const { serveProfileSwitch } = await import('#/platform/profile')
    return serveProfileSwitch(context(data))
  })
export const profileSwitchSubmit = submit(
  profileSwitchMutation,
  profileSwitchInput.read,
)

const showWatchedInput = input({ show: 'mostrar' })
const showWatchedMutation = createServerFn({ method: 'POST' })
  .validator(showWatchedInput.validate)
  .handler(async ({ data }) => {
    const { serveShowWatched } = await import('#/platform/profile')
    return serveShowWatched(context(data))
  })
export const showWatchedSubmit = submit(
  showWatchedMutation,
  showWatchedInput.read,
)

const reactionsInput = input({
  action: 'acao',
  target: 'alvo',
  id: 'id',
  text: 'texto',
  back: 'voltar',
})
const reactionsMutation = createServerFn({ method: 'POST' })
  .validator(reactionsInput.validate)
  .handler(async ({ data }) => {
    const { serveReactions } = await import('#/platform/reactions')
    return serveReactions(context(data))
  })
export const reactionsSubmit = submit(reactionsMutation, reactionsInput.read)

const followInput = input({ action: 'acao' })
const followMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: { handle: string; input: ReturnType<typeof followInput.read> }) => ({
      handle: data.handle,
      fields: followInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveFollow } = await import('#/platform/follows')
    return serveFollow(context(data.fields), parameter(data.handle))
  })
export const followSubmit = submit(followMutation, (form, url) => ({
  handle: segment(url, 2),
  input: followInput.read(form),
}))
