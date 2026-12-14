import { input, type Command } from './mutation-input'

export const historyInput = input({
  action: 'acao',
  origin: 'origem',
  id: 'id',
  day: 'dia',
  unknownDay: 'nao-lembro',
  rating: 'nota',
  thought: 'achou',
  rewatch: 'revisto',
  spoiler: 'spoiler',
  onlyMe: 'so-eu',
})
export type HistoryInput = ReturnType<typeof historyInput.read>
export type HistoryCommand = Command<HistoryInput>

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

export const showHistoryInput = input({ show: 'mostrar' })
type ShowHistoryInput = ReturnType<typeof showHistoryInput.read>
export type ShowHistoryCommand = Command<ShowHistoryInput>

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
