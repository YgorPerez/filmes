// Every page loads the router. Keep the service copy out of its search validators (#5534).

/** What a form of the screen did, as it says when she comes back. */
export const SERVICE_NOTICES = [
  'confirmada',
  'mantida',
  'desfeito',
  'dispensado',
  'respondido',
] as const
export type ServiceNotice = (typeof SERVICE_NOTICES)[number]
export const isServiceNotice = (value: unknown): value is ServiceNotice =>
  (SERVICE_NOTICES as readonly unknown[]).includes(value)

/** Why a form of the screen did nothing. `servico`: the service did not end
 * the connection; `apagar`: she disconnected, and what came is still here;
 * `mudou`: the question she answered is another by now. */
export const SERVICE_ERRORS = [
  'servico',
  'consentimento',
  // Of a login with a password: none came, the service did not take it, too
  // many tries of hers or of everybody's, or no answer.
  'dados',
  'senha',
  'tentativas',
  'fila',
  'indisponivel',
  'apagar',
  'mudou',
  'falha',
] as const
export type ServiceError = (typeof SERVICE_ERRORS)[number]
export const isServiceError = (value: unknown): value is ServiceError =>
  (SERVICE_ERRORS as readonly unknown[]).includes(value)
