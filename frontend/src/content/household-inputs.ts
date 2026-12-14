import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const householdActionInput = input(
  { action: 'acao', name: 'nome', person: 'pessoa' },
  { services: 'servico' },
)
export type HouseholdActionInput = ReturnType<typeof householdActionInput.read>
export type HouseholdActionCommand = Command<HouseholdActionInput>

export const householdCollectionInput = input({
  action: 'acao',
  film: 'filme',
  format: 'formato',
})
export type HouseholdCollectionInput = ReturnType<
  typeof householdCollectionInput.read
>
export type HouseholdCollectionCommand = Command<HouseholdCollectionInput>

export const householdListInput = input({
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
export type HouseholdListInput = ReturnType<typeof householdListInput.read>
export type HouseholdListCommand = Command<HouseholdListInput>

export const householdDefaultsInput = input({}, {}, 'filters')
export type HouseholdDefaultsInput = ReturnType<
  typeof householdDefaultsInput.read
>
export type HouseholdDefaultsCommand = Command<HouseholdDefaultsInput>

export const householdShowsInput = input(
  { action: 'acao', show: 'serie', upTo: 'ate', now: 'agora' },
  { episodes: 'episodio' },
)
type HouseholdShowsInput = ReturnType<typeof householdShowsInput.read>
export type HouseholdShowsCommand = Command<HouseholdShowsInput>

export const householdCreateInput = input(
  { name: 'nome' },
  { members: 'pessoas' },
)
export type HouseholdCreateInput = ReturnType<typeof householdCreateInput.read>
export type HouseholdCreateCommand = Command<HouseholdCreateInput>

export const linkListInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
type LinkListInput = ReturnType<typeof linkListInput.read>
export type LinkListCommand = Command<LinkListInput>
