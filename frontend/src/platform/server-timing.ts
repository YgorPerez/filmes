// How long each engine call of a request took (#888, map #887): the app's
// engine (`engine.ts`) times every `run`, keeps it in the request's scope
// (`request-scope.ts`) and writes a log line for a call over
// `SLOW_ENGINE_MS`; the server (`server.ts`) sends the request's calls back
// as `Server-Timing`, which the browser's network panel shows, with the
// parts a call names (the Estatísticas' sections, #1085). A call is
// named by the function that called the engine (`options`, `seedTiles`),
// read from the stack: no Pessoa, no slug, no query ever enters the name.
// Server only.

import type { Engine } from '@filmes/engine'
import {
  recordEngineTiming,
  requestLabel,
  type EngineTiming,
} from './request-scope'

/** An engine call slower than this gets a log line. */
const SLOW_ENGINE_MS = 500

/** At most this many calls go in the header; the total always does. */
const MAX_ENTRIES = 40

/** The name of the timing wrapper's own frame, which the stack skips. */
const WRAPPER = 'timedEngineRun'

/** The name of the function that called the engine, from a stack trace:
 * the first frame after the wrapper's, `options` of `Object.options`, the
 * file's name for an anonymous one; `engine` when there is none. */
export function callerOf(stack: string | undefined): string {
  const lines = (stack ?? '').split('\n')
  const after = lines.findIndex((line) => line.includes(WRAPPER))
  for (const line of lines.slice(after + 1)) {
    const frame = /^\s*at (?:async )?(?:(.+?) \()?(.+?)(?::\d+)*\)?$/.exec(line)
    if (!frame) continue
    const [, fn, file = ''] = frame
    const name = fn?.split('.').at(-1)
    const base = file
      .split(/[/\\]/)
      .at(-1)
      ?.replace(/[-.][^-.]*$/, '')
    const chosen = name && name !== '<anonymous>' ? name : base
    const clean = (chosen ?? '').replace(/[^\w-]/g, '')
    return clean === '' ? 'engine' : clean
  }
  return 'engine'
}

/** `base`, each call timed into the request's scope, and a log line for a
 * call over `SLOW_ENGINE_MS`. `now` and `write` are for the tests. */
export function timedEngine(
  base: Engine,
  {
    now = () => performance.now(),
    write = (line: string) => console.log(line),
  }: { now?: () => number; write?: (line: string) => void } = {},
): Engine {
  const run: Engine['run'] = async function timedEngineRun(effect, options) {
    const site = new Error('engine call')
    const name = callerOf(site.stack)
    // The parts the call names (`timedPart`, #1085), as `statsPage.crew`.
    const onTiming = (part: string, partMs: number) => {
      options?.onTiming?.(part, partMs)
      recordEngineTiming({ name: `${name}.${part}`, ms: partMs, part: true })
    }
    const start = now()
    try {
      return await base.run(effect, { ...options, onTiming })
    } finally {
      const ms = now() - start
      recordEngineTiming({ name, ms })
      if (ms > SLOW_ENGINE_MS) {
        const label = requestLabel()
        write(
          `engine: slow ${name} ${Math.round(ms)}ms${label ? ` (${label})` : ''}`,
        )
      }
    }
  }
  return { run, dispose: base.dispose }
}

/** `Server-Timing` for the request's engine calls: one entry per call and
 * per part a call named, in the order they ended
 * (`e1;desc="options";dur=12.3`), and the calls' sum as `engine`, without
 * the parts, which are inside their calls. Undefined when the request ran
 * none. */
export function serverTimingHeader(
  timings: readonly EngineTiming[],
): string | undefined {
  if (timings.length === 0) return undefined
  const dur = (ms: number) => Math.round(ms * 10) / 10
  const calls = timings.filter((t) => t.part !== true)
  const total = calls.reduce((sum, t) => sum + t.ms, 0)
  return [
    `engine;desc="${calls.length} engine calls";dur=${dur(total)}`,
    ...timings
      .slice(0, MAX_ENTRIES)
      .map((t, i) => `e${i + 1};desc="${t.name}";dur=${dur(t.ms)}`),
  ].join(', ')
}

/** `response` with the request's `Server-Timing`; a response whose headers
 * cannot change (a fetched one) is copied first. */
export function withServerTiming(
  response: Response,
  timings: readonly EngineTiming[],
): Response {
  const header = serverTimingHeader(timings)
  if (header === undefined) return response
  try {
    response.headers.append('Server-Timing', header)
    return response
  } catch {
    const copy = new Response(response.body, response)
    copy.headers.append('Server-Timing', header)
    return copy
  }
}
