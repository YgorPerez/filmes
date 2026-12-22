import type { FailureStep } from './failure-report'
import { recoveryKind, resolverOrigin } from './playback-recovery'

type Operation = 'start' | 'replacement' | 'retry' | 'selection'
type Entry = {
  operation: Operation | 'media'
  duration: number
  status: number
  reason: string
  format: 'json' | 'unreadable' | 'none'
  origin?: string
}

function category(reason?: string) {
  if (reason === undefined) return 'success'
  if (reason === 'malformed' || reason === 'network_timeout') return reason
  const kind = recoveryKind(reason)
  return typeof kind === 'string' ? kind : 'unknown'
}

/** The player's last steps, for the debugger and for a Relatório de falha
 * (#2924). Never retain the Response, an exception or arbitrary text from
 * either side of the proxy. */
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
          origin: resolverOrigin(header),
        })
      }
    }
  }
  /** As a Relatório de falha tells them, counted back from now. */
  function steps(): FailureStep[] {
    const now = performance.now()
    return recent().map(({ at, entry: { operation, ...said } }) => ({
      ...said,
      step: operation,
      ago: Math.round(now - at),
    }))
  }
  return { media, begin, read: () => recent().map(({ entry }) => entry), steps }
}
export type ResolverAttempt = ReturnType<
  ReturnType<typeof playbackTrace>['begin']
>
export type ResolverTrace = ReturnType<ResolverAttempt>
