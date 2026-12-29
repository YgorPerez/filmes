import { errorFacts } from './error-facts.ts'
import {
  isCancelled,
  reportFailure,
  type PageFailure,
} from './failure-report.ts'

// The errors no code of the app's screens caught (#2935), the site's page-failures.ts. One that React Native closes the
// app for is written by the native side before it does (`crashed`, AppCrashes.kt) and leaves on the next opening.

/** Where she is and who is there. */
export type AppPlace = {
  /** The page's route, with its parameters' names: `/filme/$id`. */
  route?: string
  film?: string
  watchers: readonly string[]
  guest: boolean
}

type Handler = (error: unknown, fatal?: boolean) => void
type Runtime = {
  /** Names the JavaScript running, as its source map is on the server. */
  bundle: string
  /** React Native's global `ErrorUtils`. */
  errors?: {
    getGlobalHandler: () => Handler
    setGlobalHandler: (next: Handler) => void
  }
  /** Hermes: React Native only listens to rejections in development. */
  hermes?: {
    enablePromiseRejectionTracker?: (options: {
      allRejections: boolean
      onUnhandled: (id: number, error: unknown) => void
    }) => void
  }
  call: (action: string, body: string) => Promise<unknown>
  crashed: (failure: string) => void
}

/** The name of the JavaScript that runs: an update's, or the one the APK of
 * `code` came with (`frontend/scripts/app-update.ts`). */
export const bundleName = (code: number, update?: string | null) =>
  `finder-${update ?? code}.js`

/** The lines of `error` in `bundle`. Hermes says each as `address at
 * <file>:1:<byte>`, and counts bytes from 0. Its own code, such as that of
 * promises, is in `InternalBytecode.js`, which no source map of ours knows. */
export const bundleStack = (error: unknown, bundle: string) =>
  [
    ...String((error as Partial<Error> | null | undefined)?.stack).matchAll(
      /\(address at (?!InternalBytecode\.js:)[^\n]*:(\d+):(\d+)\)$/gm,
    ),
  ]
    .slice(0, 12)
    .map(([, line, byte]) => `${bundle}:${line}:${Number(byte) + 1}`)

/** The route of expo-router's `segments`: `(abas)`, `filme`, `[id]`. */
export const routeOf = (segments: readonly string[]) =>
  `/${segments
    .filter((s) => !s.startsWith('('))
    .map((s) => s.replace(/^\[(?:\.\.\.)?(.+)\]$/, '$$$1'))
    .join('/')}`

/** Hears the errors from here on. The answer says where she is, each time
 * that changes. */
export function watchErrors({
  bundle,
  errors,
  hermes,
  call,
  crashed,
}: Runtime) {
  let place: AppPlace = { watchers: [], guest: false }
  let told = ''
  const failureOf = (error: unknown): PageFailure => {
    const { route, film } = place
    const facts = {
      ...errorFacts(error, (from) => bundleStack(from, bundle)),
      route,
      film,
    }
    return { operation: 'page', ...facts }
  }
  const before = errors?.getGlobalHandler()
  errors?.setGlobalHandler((error, fatal) => {
    try {
      if (fatal) crashed(JSON.stringify(failureOf(error)))
      else reportFailure(failureOf(error), place.watchers)
    } catch {
      /* A report that fails is not a failure to report. */
    }
    before?.(error, fatal)
  })
  hermes?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_, error) => {
      // One with a code is the device's or the server's answer (`offline`,
      // `refused`), which the screens know.
      const { code } = (error ?? {}) as { code?: unknown }
      if (isCancelled(error) || typeof code === 'string') return
      reportFailure(failureOf(error), place.watchers)
    },
  })
  return (next: AppPlace) => {
    place = next
    const { watchers, guest } = next
    const running = JSON.stringify({ running: bundle, watchers, guest })
    if (running === told) return
    told = running
    void call('falha', running).catch(() => undefined)
  }
}
