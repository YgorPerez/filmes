import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const diaryInput = input({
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

export const profileSwitchInput = input({ publicProfile: 'publico' })
type ProfileSwitchInput = ReturnType<typeof profileSwitchInput.read>
export type ProfileSwitchCommand = Command<ProfileSwitchInput>

export const showWatchedInput = input({ show: 'mostrar' })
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

export const followInput = input({ action: 'acao' })
type FollowInput = ReturnType<typeof followInput.read>
export type FollowCommand = Command<FollowInput>
