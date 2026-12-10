import { RATING_MODE_PATH } from './gallery-rating'

const BACK_PATHS = new Set<string>([
  RATING_MODE_PATH,
  '/meu-gosto/notas',
  '/meu-gosto/importar',
])

export function ownerSagaBack(value: string | null) {
  const back = new URL('/meu-gosto/notas', 'https://local.invalid')
  if (!value?.startsWith('/')) return back
  const candidate = URL.parse(value, back)
  if (candidate === null) return back
  return candidate.origin === back.origin && BACK_PATHS.has(candidate.pathname)
    ? candidate
    : back
}

export function ownerSagaAction(back: string, person?: string) {
  const query = new URLSearchParams({ volta: back })
  if (person !== undefined) query.set('pessoa', person)
  return '/sagas/enviar?' + query.toString()
}
