import { createServerFn } from '@tanstack/react-start'
import { within } from './form-fields'
import { ownerMiddleware, requireOwner } from './owner'

// "Restaurar de um pacote" (#642), beside "Baixar meus dados" on Meu
// gosto: the upload posts to `RESTORE_PATH`, which comes back with the
// preview's token (`?restaurar=`), then with what the confirm did
// (`?restauro=`, `?restauro-erro=`). Shared by the page and the server.

export const RESTORE_PATH = '/meus-dados/restaurar'

/** Why a restore did not go through, in `?restauro-erro=`. */
const RESTORE_REFUSALS = [
  'sem-arquivo',
  'nao-e-pacote',
  'versao',
  'sem-conta',
  'expirou',
  'falha',
  'indisponivel',
] as const

export type RestoreRefusal = (typeof RESTORE_REFUSALS)[number]

/** A preview's token: what `crypto.randomUUID` gives. */
const TOKEN = /^[0-9a-f-]{36}$/u

/** Meu gosto's search params of the restore. */
export const restoreSearch = (search: Record<string, unknown>) => ({
  restaurar:
    typeof search.restaurar === 'string' && TOKEN.test(search.restaurar)
      ? search.restaurar
      : undefined,
  restauro: search.restauro === 'feito' ? ('feito' as const) : undefined,
  'restauro-erro': within(RESTORE_REFUSALS)(search['restauro-erro'])
    ? search['restauro-erro']
    : undefined,
})

/** What the package uploaded under `token` would bring, for her Conta;
 * null once it is gone. */
export const readRestorePreview = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((token: unknown) => (typeof token === 'string' ? token : ''))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRestorePreview } = await import('#/platform/my-data-restore')
    return appRestorePreview(data)
  })
