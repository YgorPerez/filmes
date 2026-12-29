import { reportFailure } from './failure-report.ts'

/** Why Android did not download a picture, in a report's words: the kind of
 * the native error (`ssl_handshake_exception`), and the status an answer had.
 * The rest of its message can quote the link. */
function whyNotFetched(error: unknown) {
  const { name, message } = (error ?? {}) as {
    name?: unknown
    message?: unknown
  }
  const kind = /(?:^|[.$])([A-Z][A-Za-z\d]{2,50})$/.exec(String(name))?.[1]
  const status = /\bcode=(\d{3})\b/.exec(String(message))?.[1]
  return {
    reason:
      kind
        ?.replace(/(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, '_')
        .toLowerCase() ?? 'unknown',
    ...(status && { status: Number(status) }),
  }
}

/** Android can refuse a prefetch with false or a rejection. Let the card
 * retry, but report each kind only once in this app session. */
export function cardPictures(prefetch: (uri: string) => Promise<boolean>) {
  const asked = new Set<string>()
  const reported = new Set<string>()
  function failed(
    uri: string,
    code: 'picture_prefetch' | 'picture_display',
    why?: { reason: string; status?: number },
  ) {
    asked.delete(uri)
    if (reported.has(code)) return
    reported.add(code)
    reportFailure({
      operation: 'page',
      code,
      ...(why && { steps: [{ step: 'prefetch', ago: 0, ...why }] }),
    })
  }
  return {
    async fetch(uri: string) {
      if (asked.has(uri)) return
      asked.add(uri)
      try {
        if (await prefetch(uri)) return
        failed(uri, 'picture_prefetch', { reason: 'refused' })
      } catch (error) {
        failed(uri, 'picture_prefetch', whyNotFetched(error))
      }
    },
    loaded: (uri: string) => asked.add(uri),
    failed: (uri: string) => failed(uri, 'picture_display'),
  }
}
