import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const setupSkipInput = input({ step: 'passo' })
type SetupSkipInput = ReturnType<typeof setupSkipInput.read>
export type SetupSkipCommand = Command<SetupSkipInput>

export const personActionInput = input({
  action: 'acao',
  target: 'alvo',
  year: 'ano',
  film: 'filme',
  name: 'nome',
  rating: 'nota',
  text: 'texto',
  reaction: 'reacao',
  source: 'fonte',
  group: 'grupo',
  subject: 'assunto',
  question: 'pergunta',
  what: 'tipo',
  id: 'id',
  email: 'email',
  keeper: 'cuidador',
  films: 'filmes',
  add: 'adicionar',
  remove: 'tirar',
  back: 'voltar',
  filmSearch: 'filme_busca',
  targetSearch: 'alvo_busca',
})
export type PersonActionInput = ReturnType<typeof personActionInput.read>
export type PersonActionCommand = Command<PersonActionInput>

export const claimKeeperActionInput = input({ action: 'acao' })
type ClaimKeeperActionInput = ReturnType<typeof claimKeeperActionInput.read>
export type ClaimKeeperActionCommand = Command<ClaimKeeperActionInput>

export const stremioFormInput = input({
  action: 'acao',
  film: 'filme',
  unseen: 'nao-vi',
  rating: 'nota',
  back: 'voltar',
})
export type StremioFormInput = ReturnType<typeof stremioFormInput.read>
export type StremioFormCommand = Command<StremioFormInput>

export const personCreateInput = input({
  aliases: 'apelidos',
  owner: 'dono',
  email: 'email',
  birthYear: 'nascimento',
  name: 'nome',
  back: 'voltar',
})
export type PersonCreateInput = ReturnType<typeof personCreateInput.read>
export type PersonCreateCommand = Command<PersonCreateInput>
