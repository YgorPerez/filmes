import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const rateModeInput = input({}, {}, 'marks')
export type RateModeInput = ReturnType<typeof rateModeInput.read>
export type RateModeCommand = Command<RateModeInput> & {
  search: URLSearchParams
}

export const choiceSettingsInput = input(
  { action: 'acao', person: 'pessoa' },
  {},
  'settings',
)
export type ChoiceSettingsInput = ReturnType<typeof choiceSettingsInput.read>
export type ChoiceSettingsCommand = Command<ChoiceSettingsInput>

export const programsInput = input(
  { action: 'acao', previous: 'anterior', name: 'nome' },
  {},
  'filters',
)
export type ProgramsInput = ReturnType<typeof programsInput.read>
export type ProgramsCommand = Command<ProgramsInput>

export const rateInput = input({}, {}, 'ratings')
export type RateInput = ReturnType<typeof rateInput.read>
export type RateCommand = Command<RateInput>

export const linkSagaInput = input(
  { saga: 'saga' },
  { films: 'filme' },
  'ratings',
)
export type LinkSagaInput = ReturnType<typeof linkSagaInput.read>
export type LinkSagaCommand = Command<LinkSagaInput> & {
  search: URLSearchParams
}

export const linkSeenCheckInput = input(
  { session: 'sessao', token: 'chave', person: 'presente' },
  { films: 'filme', sagaFilms: 'saga-filme' },
  'ratings',
)
export type LinkSeenCheckInput = ReturnType<typeof linkSeenCheckInput.read>
export type LinkSeenCheckCommand = Command<LinkSeenCheckInput>

export const ownerSagaInput = input(
  { saga: 'saga' },
  { films: 'filme' },
  'ratings',
)
type OwnerSagaInput = ReturnType<typeof ownerSagaInput.read>
export type OwnerSagaCommand = Command<OwnerSagaInput> & {
  search: URLSearchParams
}
