export const transferKinds = [
  'imdb',
  'letterboxd',
  'letterboxd-watchlist',
  'zip',
  'import',
  'restore',
] as const
export type TransferKind = (typeof transferKinds)[number]
export type TransferStage =
  | 'idle'
  | 'listening'
  | 'select'
  | 'reading'
  | 'scale'
  | 'map'
  | 'preview'
  | 'applying'
  | 'confirm'
  | 'save'
  | 'saving'
  | 'done'
  | 'failed'
  | 'cancelled'

export const scoreScales = ['10', '100', '5', '3'] as const

export function fileResult(value: string) {
  if (value.startsWith('saved:'))
    return { status: 'saved', path: value.slice(6) } as const
  if (
    value === 'cancelled' ||
    value === 'unavailable' ||
    value === 'denied' ||
    value === 'expired' ||
    value === 'invalid'
  )
    return { status: value } as const
  return { status: 'failed' } as const
}
