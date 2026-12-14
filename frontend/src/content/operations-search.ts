import { within } from './form-fields'
/** What a form did. */
const OPERATIONS_NOTICES = ['avaliando', 'repetindo', 'enviado'] as const
export type OperationsNotice = (typeof OPERATIONS_NOTICES)[number]
export const isOperationsNotice = within(OPERATIONS_NOTICES)

/** Why a form did nothing. */
export const OPERATIONS_REFUSALS = [
  'em-andamento',
  'sem-pasta',
  'pedido',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type OperationsRefusal = (typeof OPERATIONS_REFUSALS)[number]
export const isOperationsRefusal = within(OPERATIONS_REFUSALS)

/** The SQL a query asks the console for: the text, or undefined when there
 * is none. */
export const consultSql = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined
