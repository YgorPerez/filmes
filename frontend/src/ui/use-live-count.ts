import { sessionCountSubmit } from '#/content/session-mutations'
import { sessionEditCountSubmit } from '#/content/session-mutations'

import { useEffect, useState } from 'react'
import type { RequestCount } from '#/content/request-count'

// Pedir filme's live count (#1634): the form, as it is now, posted to
// `/sessoes/nova/contar` a beat after the last tap, while a screen that
// shows the count is open. The last answer stays while the next comes
// (`stale`), so the line goes italic instead of spinning.

/** Where the form goes to be counted. */
export const COUNT_PATH = '/sessoes/nova/contar'

/** How long the count waits after the last tap. */
const COUNT_DELAY = 300

/** The fields that never change the count: the screen she is on and the
 * sentence, which only Ler reads. */
const IGNORED = new Set(['passo', 'pedido'])

/** The form's fields as a body; the same fields, the same key. */
export function countBodyOf(data: FormData): string {
  const body = new URLSearchParams()
  for (const [name, value] of data)
    if (typeof value === 'string' && !IGNORED.has(name))
      body.append(name, value)
  return body.toString()
}

/** A failure reads as a count the engine could not give. */
const FAILED: RequestCount = { total: null, uncounted: [], narrowing: [] }

/** The count of the form `data` while `on`, asked at `path` (Editar o
 * pedido's own, #1640): the last answer (null before the first) and
 * whether the form changed since. */
export function useLiveCount(
  data: FormData | null,
  on: boolean,
  path?: string,
) {
  const [answer, setAnswer] = useState<{
    key: string
    count: RequestCount
  } | null>(null)
  const key = data === null ? null : countBodyOf(data)
  useEffect(() => {
    if (!on || key === null) return
    const stale = new AbortController()
    const timer = setTimeout(() => {
      const fields = new FormData()
      for (const [name, value] of new URLSearchParams(key))
        fields.append(name, value)
      const count = path ? sessionEditCountSubmit : sessionCountSubmit
      count(path ?? COUNT_PATH, fields, { signal: stale.signal })
        .then((result) =>
          'value' in result && result.value && 'total' in result.value
            ? result.value
            : FAILED,
        )
        .then(
          (count) => {
            if (!stale.signal.aborted) setAnswer({ key, count })
          },
          () => {
            if (!stale.signal.aborted) setAnswer({ key, count: FAILED })
          },
        )
    }, COUNT_DELAY)
    return () => {
      stale.abort()
      clearTimeout(timer)
    }
  }, [key, on, path])
  return {
    count: answer?.count ?? null,
    stale: answer !== null && answer.key !== key,
  }
}
