import { reportFailure } from './failure-report.ts'

/** Android can refuse a prefetch with false or a rejection. Let the card
 * retry, but report each kind only once in this app session. */
export function cardPictures(prefetch: (uri: string) => Promise<boolean>) {
  const asked = new Set<string>()
  const reported = new Set<string>()
  function failed(uri: string, code: 'picture_prefetch' | 'picture_display') {
    asked.delete(uri)
    if (reported.has(code)) return
    reported.add(code)
    reportFailure({ operation: 'page', code })
  }
  return {
    async fetch(uri: string) {
      if (asked.has(uri)) return
      asked.add(uri)
      try {
        if (await prefetch(uri)) return
      } catch {
        // Native errors can contain the URL. Report only the failed step below.
      }
      failed(uri, 'picture_prefetch')
    },
    loaded: (uri: string) => asked.add(uri),
    failed: (uri: string) => failed(uri, 'picture_display'),
  }
}
