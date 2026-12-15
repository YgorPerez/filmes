// What the deploy checks from outside, over the internet, after putting the
// app live, copied from pesquisa-relacionamentos (`check-live.ts` there): the
// `/` page arrives as HTML, each `/assets/*.js` and `/assets/*.css` it cites
// arrives with its type, and not as an HTML error page, `/saude` says `ok`
// (the database opens and the user data store answers a read, #483), and
// http leads to https with the query along; with the old name, a path on it
// leads with a 301 to the same path on the host (#1807). `deploy.yml` calls
// it like this, from `frontend/`:
//
//   node scripts/check-live.ts finder.temestudo.cloud <sha> cinema.temestudo.cloud
//
// The TanStack page carries a NUL byte (the `"__root__\0"` id of the
// dehydrated root route), and `grep` reads it as binary: here the search is
// on the text.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { appendFileSync } from 'node:fs'
import { stopwatch } from './stopwatch.ts'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export type CheckOptions = {
  host: string
  /** The name before `host`, which must only redirect to it. */
  oldHost?: string
  /** Goes in the page's query, to bust the cache of whoever is in between. */
  mark: string
  fetch?: Fetch
  /** How long, in total, to keep trying while the app comes up. */
  deadlineMs?: number
  /** How long to wait between two attempts. */
  intervalMs?: number
  wait?: (ms: number) => Promise<void>
  now?: () => number
}

export type AssetPerf = {
  path: string
  cacheControl: string | null
  encoding: string | null
  immutable: boolean
  compressed: boolean
}

export type LivePerf = {
  coldTtfbMs: number
  warmTtfbMs: number
  assets: AssetPerf[]
}

export type CheckResult =
  | { ok: true; lines: string[]; perf: LivePerf }
  | { ok: false; reason: string }

const ASSET = /\/assets\/[A-Za-z0-9._-]+\.(?:js|css)/g

/** The type each asset extension must carry. */
const ASSET_TYPE = { js: /javascript/i, css: /^text\/css\b/i } as const

/** The start of what came, on one line, for the error message. */
function excerpt(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 200 ? `${line.slice(0, 200)}…` : line
}

class Failure extends Error {}

const NO_CACHE = {
  cache: 'no-store',
  headers: { 'cache-control': 'no-cache' },
} as const

async function checkPage(
  fetch: Fetch,
  base: string,
  mark: string,
  now: () => number,
) {
  const coldStart = now()
  const page = await fetch(`${base}?check=${mark}`, {
    ...NO_CACHE,
    signal: AbortSignal.timeout(15_000),
  })
  const coldTtfbMs = Math.max(0, Math.round(now() - coldStart))
  if (page.status !== 200) throw new Failure(`/ answered ${page.status}`)
  const pageType = page.headers.get('content-type') ?? '(no content-type)'
  if (!/^text\/html\b/i.test(pageType))
    throw new Failure(`/ arrived as ${pageType}, not as HTML`)
  const html = await page.text()

  const warmStart = now()
  const warmPage = await fetch(base, {
    signal: AbortSignal.timeout(15_000),
  })
  const warmTtfbMs = Math.max(0, Math.round(now() - warmStart))
  await warmPage.body?.cancel()
  if (warmPage.status !== 200)
    throw new Failure(`warm / answered ${warmPage.status}`)

  return { html, pageType, coldTtfbMs, warmTtfbMs }
}

async function checkAssets(
  fetch: Fetch,
  host: string,
  html: string,
  lines: string[],
) {
  const base = `https://${host}/`
  const assets = [...new Set(html.match(ASSET))]
  if (!assets.some((a) => a.endsWith('.js')))
    throw new Failure(`the HTML of / cites no /assets/*.js: ${excerpt(html)}`)
  // All together; the first failure, in page order, is the reason.
  const arrivals = await Promise.all(
    assets.map(async (path) => {
      const response = await fetch(new URL(path, base).href, {
        ...NO_CACHE,
        signal: AbortSignal.timeout(15_000),
      })
      await response.body?.cancel()
      const type = response.headers.get('content-type') ?? '(no content-type)'
      const expected = path.endsWith('.js') ? ASSET_TYPE.js : ASSET_TYPE.css
      const right = response.status === 200 && expected.test(type)
      const cacheControl = response.headers.get('cache-control')
      const encoding = response.headers.get('content-encoding')
      return {
        path,
        type,
        right,
        status: response.status,
        perf: {
          path,
          cacheControl,
          encoding,
          immutable: /\bimmutable\b/i.test(cacheControl ?? ''),
          compressed: /\b(?:br|gzip|zstd)\b/i.test(encoding ?? ''),
        } satisfies AssetPerf,
      }
    }),
  )
  const assetPerfs: AssetPerf[] = []
  for (const { path, type, right, status, perf } of arrivals) {
    if (!right) throw new Failure(`${path} arrived with ${status} and ${type}`)
    lines.push(`${host}: ${path} arrives as ${type}`)
    assetPerfs.push(perf)
  }
  return assetPerfs
}

async function checkOldHostRedirect(
  fetch: Fetch,
  host: string,
  oldHost: string,
  lines: string[],
) {
  const old = `https://${oldHost}/sessoes?x=1`
  const same = `https://${host}/sessoes?x=1`
  const moved = await fetch(old, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  })
  await moved.body?.cancel()
  const to = moved.headers.get('location')
  if (moved.status !== 301 || to !== same)
    throw new Failure(
      `${old} answered ${moved.status} to ${to ?? 'nothing'}, not a 301 to ${same}`,
    )
  lines.push(`${host}: ${old} leads to ${same} (301)`)
}

/** One attempt: the lines of what passed and live-perf timings, or a `Failure`
 * with what went wrong and what came. */
async function checkOnce(
  fetch: Fetch,
  host: string,
  mark: string,
  now: () => number,
  oldHost: string | undefined,
) {
  const base = `https://${host}/`
  const lines: string[] = []

  const { html, pageType, coldTtfbMs, warmTtfbMs } = await checkPage(
    fetch,
    base,
    mark,
    now,
  )
  lines.push(`${host}: / arrives as ${pageType}`)
  const assetPerfs = await checkAssets(fetch, host, html, lines)

  const health = await fetch(`${base}saude`, {
    ...NO_CACHE,
    signal: AbortSignal.timeout(15_000),
  })
  const word = (await health.text()).trim()
  if (health.status !== 200 || word !== 'ok')
    throw new Failure(
      `/saude answered ${health.status} ${excerpt(word) || '(empty)'}: the database or the user data does not answer`,
    )
  lines.push(`${host}: /saude says ok (database and user data)`)

  const http = `http://${host}/?x=1`
  const https = `https://${host}/?x=1`
  const redirect = await fetch(http, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  })
  await redirect.body?.cancel()
  const target = redirect.headers.get('location')
  if (target !== https)
    throw new Failure(
      `${http} leads to ${target ?? 'nothing'}, not to ${https}`,
    )
  lines.push(`${host}: ${http} leads to ${https}`)

  if (oldHost) await checkOldHostRedirect(fetch, host, oldHost, lines)

  const immutableCount = assetPerfs.filter((a) => a.immutable).length
  const compressedCount = assetPerfs.filter((a) => a.compressed).length
  lines.push(`${host}: TTFB cold ${coldTtfbMs} ms, warm ${warmTtfbMs} ms`)
  lines.push(
    `${host}: assets ${assetPerfs.length} (${immutableCount}/${assetPerfs.length} immutable cache, ${compressedCount}/${assetPerfs.length} compressed)`,
  )

  return {
    lines,
    perf: { coldTtfbMs, warmTtfbMs, assets: assetPerfs } satisfies LivePerf,
  }
}

/** Checks the host, trying again every `intervalMs` until `deadlineMs`: the
 * container has just swapped, and the first connection may drop. */
export async function checkLive({
  host,
  oldHost,
  mark,
  fetch: get = fetch,
  deadlineMs = 60_000,
  intervalMs = 5_000,
  wait = (ms) => new Promise((ready) => setTimeout(ready, ms)),
  now = Date.now,
}: CheckOptions): Promise<CheckResult> {
  const limit = now() + deadlineMs
  let attempts = 0
  for (;;) {
    attempts++
    try {
      const { lines, perf } = await checkOnce(get, host, mark, now, oldHost)
      return { ok: true, lines, perf }
    } catch (error) {
      const reason =
        error instanceof Failure
          ? error.message
          : `the connection failed: ${String((error as Error)?.cause ?? error)}`
      if (now() + intervalMs > limit)
        return {
          ok: false,
          reason: `${host}: ${reason} (${attempts} attempts in ${Math.round(deadlineMs / 1000)} s)`,
        }
      await wait(intervalMs)
    }
  }
}

export function formatLivePerfSummary(host: string, perf: LivePerf): string {
  const immutableCount = perf.assets.filter((a) => a.immutable).length
  const compressedCount = perf.assets.filter((a) => a.compressed).length
  return [
    `### Live perf (${host})`,
    '',
    '| Metric | Value |',
    '| --- | ---: |',
    `| Cold TTFB (\`/\`) | ${perf.coldTtfbMs} ms |`,
    `| Warm TTFB (\`/\`) | ${perf.warmTtfbMs} ms |`,
    `| Assets with \`immutable\` cache | ${immutableCount}/${perf.assets.length} |`,
    `| Assets compressed (\`br\`/\`gzip\`/\`zstd\`) | ${compressedCount}/${perf.assets.length} |`,
  ].join('\n')
}

if (import.meta.main) {
  const [host, mark, oldHost] = process.argv.slice(2)
  if (!host || !mark) {
    console.error(
      '[live] Usage: node scripts/check-live.ts <host> <sha> [<old host>]',
    )
    process.exit(1)
  }
  const say = (line: string) => console.log(`[live] ${line}`)
  const r = await stopwatch(say).step('Outside check', () =>
    checkLive({ host, mark, oldHost }),
  )
  if (r.ok) {
    for (const line of r.lines) say(line)
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `${formatLivePerfSummary(host, r.perf)}\n\n`,
      )
    }
  } else {
    console.error(`::error title=Site live::${r.reason}`)
    process.exit(1)
  }
}
