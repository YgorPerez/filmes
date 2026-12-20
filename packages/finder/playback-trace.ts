import { recoveryKind } from './playback-recovery'

type Operation = 'start' | 'replacement' | 'retry' | 'selection'
type Entry = {
  operation: Operation | 'media'
  duration: number
  status: number
  reason: string
  format: 'json' | 'unreadable' | 'none'
  origin?: string
}

const origin =
  /^(add|info|select|link)\/(rejected|malformed|timeout|transport|local)$/

function category(reason?: string) {
  if (reason === undefined) return 'success'
  if (reason === 'malformed' || reason === 'network_timeout') return reason
  const kind = recoveryKind(reason)
  return typeof kind === 'string' ? kind : 'unknown'
}

/** Per mounted player, only for inspection in the debugger. Never retain the
 * Response, an exception or arbitrary text from either side of the proxy. */
export function playbackTrace() {
  let entries: { at: number; entry: Entry }[] = []
  function recent() {
    const now = performance.now()
    entries = entries.filter(({ at }) => now - at < 300000)
    return entries
  }
  function record(entry: Entry) {
    recent().push({ at: performance.now(), entry })
    if (entries.length > 16) entries.shift()
  }
  function media(reason: 'silent' | 'stalled' | 'error') {
    record({
      operation: 'media',
      reason,
      status: 0,
      duration: 0,
      format: 'none',
    })
  }
  function begin(operation: Operation) {
    return () => {
      const start = performance.now()
      return (response?: Response, reason?: string, parsed = false) => {
        const header = response?.headers.get('Finder-Resolver')
        record({
          operation,
          duration: Math.round(performance.now() - start),
          status: response?.status ?? 0,
          reason: category(reason),
          format: parsed ? 'json' : response ? 'unreadable' : 'none',
          origin: header && origin.test(header) ? header : undefined,
        })
      }
    }
  }
  return { media, begin, read: () => recent().map(({ entry }) => entry) }
}
export type ResolverAttempt = ReturnType<
  ReturnType<typeof playbackTrace>['begin']
>
export type ResolverTrace = ReturnType<ResolverAttempt>
