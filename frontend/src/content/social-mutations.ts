import { input, type Command, submit, segment } from './mutation-call'
import { createServerFn } from '@tanstack/react-start'
import { requestContext, parameter } from './mutation-context'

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
export type DiaryInput = ReturnType<typeof diaryInput.read>
export type DiaryCommand = Command<DiaryInput>

export const moderationActionInput = input({
  action: 'acao',
  target: 'alvo',
  report: 'denuncia',
  reason: 'motivo',
  profile: 'perfil',
  text: 'texto',
  back: 'voltar',
})
export type ModerationActionInput = ReturnType<
  typeof moderationActionInput.read
>
export type ModerationActionCommand = Command<ModerationActionInput>

const profileSwitchInput = input({ publicProfile: 'publico' })
type ProfileSwitchInput = ReturnType<typeof profileSwitchInput.read>
export type ProfileSwitchCommand = Command<ProfileSwitchInput>

const showWatchedInput = input({ show: 'mostrar' })
type ShowWatchedInput = ReturnType<typeof showWatchedInput.read>
export type ShowWatchedCommand = Command<ShowWatchedInput>

export const reactionsInput = input({
  action: 'acao',
  target: 'alvo',
  id: 'id',
  text: 'texto',
  back: 'voltar',
})
export type ReactionsInput = ReturnType<typeof reactionsInput.read>
export type ReactionsCommand = Command<ReactionsInput>

const followInput = input({ action: 'acao' })
type FollowInput = ReturnType<typeof followInput.read>
export type FollowCommand = Command<FollowInput>

const diaryMutation = createServerFn({ method: 'POST' })
  .validator(diaryInput.decode)
  .handler(async ({ data }) => {
    const { serveDiary } = await import('#/platform/feed')
    return serveDiary({ ...requestContext(), data })
  })
export const diarySubmit = submit(diaryMutation, diaryInput.read)

const moderationActionMutation = createServerFn({ method: 'POST' })
  .validator(moderationActionInput.decode)
  .handler(async ({ data }) => {
    const { serveModerationAction } = await import('#/platform/profile')
    return serveModerationAction({ ...requestContext(), data })
  })
export const moderationActionSubmit = submit(
  moderationActionMutation,
  moderationActionInput.read,
)

const profileSwitchMutation = createServerFn({ method: 'POST' })
  .validator(profileSwitchInput.decode)
  .handler(async ({ data }) => {
    const { serveProfileSwitch } = await import('#/platform/profile')
    return serveProfileSwitch({ ...requestContext(), data })
  })
export const profileSwitchSubmit = submit(
  profileSwitchMutation,
  profileSwitchInput.read,
)

const showWatchedMutation = createServerFn({ method: 'POST' })
  .validator(showWatchedInput.decode)
  .handler(async ({ data }) => {
    const { serveShowWatched } = await import('#/platform/profile')
    return serveShowWatched({ ...requestContext(), data })
  })
export const showWatchedSubmit = submit(
  showWatchedMutation,
  showWatchedInput.read,
)

const reactionsMutation = createServerFn({ method: 'POST' })
  .validator(reactionsInput.decode)
  .handler(async ({ data }) => {
    const { serveReactions } = await import('#/platform/feed')
    return serveReactions({ ...requestContext(), data })
  })
export const reactionsSubmit = submit(reactionsMutation, reactionsInput.read)

const followMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: { handle: string; input: ReturnType<typeof followInput.read> }) => ({
      handle: data.handle,
      input: followInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveFollow } = await import('#/platform/profile')
    return serveFollow(
      { ...requestContext(), data: data.input },
      parameter(data.handle),
    )
  })
export const followSubmit = submit(followMutation, (form, url) => ({
  handle: segment(url, 2),
  input: followInput.read(form),
}))
