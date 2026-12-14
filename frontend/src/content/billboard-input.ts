import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const quickReactionInput = input({ token: 'chave', rating: 'nota' })
export type QuickReactionCommand = Command<
  ReturnType<typeof quickReactionInput.read>
>

export const feedbackActionInput = input(
  {
    search: 'busca',
    correct: 'corrigir',
    film: 'filme',
    searchCatalog: 'buscar-catalogo',
    searched: 'buscado',
    key: 'tecla',
  },
  { attendees: 'presentes' },
  'responses',
)
export type FeedbackActionCommand = Command<
  ReturnType<typeof feedbackActionInput.read>
>

export const phoneVotesInput = input(
  { person: 'presente', undo: 'desfazer', request: 'pedido' },
  {
    moods: 'pedir-clima',
    yes: 'sim',
    no: 'nao',
    like: 'gostei',
    dislike: 'naogostei',
    never: 'nuncamais',
    rewatch: 'reveria',
    deck: 'deck',
  },
)
export type PhoneVotesCommand = Command<ReturnType<typeof phoneVotesInput.read>>

export const tonightInput = input({ film: 'filme' })
export type TonightCommand = Command<ReturnType<typeof tonightInput.read>>

export const pairwiseDecisionInput = input({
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
