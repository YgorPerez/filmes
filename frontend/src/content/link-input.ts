import { input } from './mutation-input'
import type { requestContext } from './mutation-context'
import type { SessionLinkSearch } from './session-link-address'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const joinCodeInput = input({ code: 'codigo' })
export type JoinCodeCommand = Command<ReturnType<typeof joinCodeInput.read>>

export const guestJoinInput = input({
  session: 'sessao',
  token: 'chave',
  name: 'nome',
})
export type GuestJoinCommand = Command<ReturnType<typeof guestJoinInput.read>>

export const nominateInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  film: 'filme',
})
export type NominateCommand = Command<ReturnType<typeof nominateInput.read>>

export const pairwiseAnswerInput = input({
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

export const groupPickInput = input(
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
