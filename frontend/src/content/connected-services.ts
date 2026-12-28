import { isServiceId, type ServiceId } from '@filmes/engine/service-ids'
import {
  isServiceError,
  isServiceNotice,
  type ServiceError,
  type ServiceNotice,
} from '@filmes/finder/service-connections'

// The addresses of the connected services (#4193, #4196): their one screen, where its forms post, and where each service's login
// goes and comes back to. Client-safe.

export const SERVICES_PATH = '/servicos'
export const SERVICES_SYNC = '/servicos/sincronizar'
export const SERVICES_ANSWER = '/servicos/responder'
export const SERVICES_UNDO = '/servicos/desfazer'
export const SERVICES_DISMISS = '/servicos/dispensar'

export const connectPath = (service: ServiceId) => `/${service}/conectar`
export const callbackPath = (service: ServiceId) => `/${service}/retorno`
export const disconnectPath = (service: ServiceId) => `/${service}/desconectar`

/** The screen at one service, open, with what its form did or why not. */
export const servicePath = (
  service: ServiceId,
  {
    feito,
    ficou = 0,
    erro,
  }: {
    feito?: ServiceNotice
    /** How many changes an undo left there. */
    ficou?: number
    erro?: ServiceError
  } = {},
) => {
  const query = new URLSearchParams({ servico: service })
  if (feito) query.set('feito', feito)
  if (ficou > 0) query.set('ficou', String(ficou))
  if (erro) query.set('erro', erro)
  return `${SERVICES_PATH}?${query}`
}

/** The screen's query. */
export const servicesSearch = (search: Record<string, unknown>) => ({
  servico:
    typeof search.servico === 'string' && isServiceId(search.servico)
      ? search.servico
      : undefined,
  feito: isServiceNotice(search.feito) ? search.feito : undefined,
  ficou:
    Number.isSafeInteger(Number(search.ficou)) && Number(search.ficou) > 0
      ? Number(search.ficou)
      : undefined,
  erro: isServiceError(search.erro) ? search.erro : undefined,
})
