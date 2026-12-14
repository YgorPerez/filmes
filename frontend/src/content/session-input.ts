import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const attendeeEditInput = input(
  { told: 'contada' },
  { attendees: 'presentes' },
)
export type AttendeeEditCommand = Command<
  ReturnType<typeof attendeeEditInput.read>
>

export const sessionDeletionInput = input({ mode: 'modo', back: 'voltar' })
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
    searchCatalog: 'buscar-catalogo',
    searched: 'buscado',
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

export const reopenInput = input({})
export type ReopenCommand = Command<ReturnType<typeof reopenInput.read>>
