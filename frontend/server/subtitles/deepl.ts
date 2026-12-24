// DeepL's API (#1944, map #1932): the cue texts of a subtitle, in batches,
// with the Casa's own key. Only text goes out, never a timing or a file.
import type { DeeplUsage, ServiceStatus } from '@filmes/finder/administration'

/** The texts one request carries: DeepL takes 50. */
const BATCH = 50
/** Requests in flight at once for one subtitle. */
const PARALLEL = 3
const TIMEOUT = 20_000

/** DeepL's target code for each profile language it translates into. */
const TARGETS: Record<string, string> = {
  'pt-BR': 'PT-BR',
  es: 'ES',
  fr: 'FR',
  de: 'DE',
  it: 'IT',
  ja: 'JA',
  ko: 'KO',
  zh: 'ZH',
  ru: 'RU',
  ar: 'AR',
}

/** The profile languages DeepL translates into. */
export const DEEPL_LANGUAGES = Object.keys(TARGETS)

/** DeepL's code for `language`, or undefined when it does not translate
 * into it (English is the source). */
export const deeplTarget = (language: string) => TARGETS[language]

/** The month's characters ran out (DeepL's 456). */
export class QuotaExceeded extends Error {}

/** A Free key ends in `:fx` and goes to the free API. The e2e points both at
 * its fake (`FILMES_DEEPL_URL`). */
const base = (key: string) =>
  process.env.FILMES_DEEPL_URL ??
  (key.endsWith(':fx')
    ? 'https://api-free.deepl.com/'
    : 'https://api.deepl.com/')

async function ask(key: string, path: string, body?: unknown) {
  const reply = await fetch(base(key) + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: 'DeepL-Auth-Key ' + key,
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  })
  if (reply.status === 456) throw new QuotaExceeded()
  // Never the key in the error: only the status.
  if (!reply.ok) throw new Error('deepl ' + reply.status)
  return (await reply.json()) as unknown
}

/** How much of the month is left, and when it renews when DeepL says. */
export async function deeplUsage(key: string) {
  const usage = (await ask(key, 'v2/usage')) as {
    character_count?: unknown
    character_limit?: unknown
    end_time?: unknown
  }
  const used = Number(usage.character_count)
  const limit = Number(usage.character_limit)
  if (!Number.isFinite(used) || !Number.isFinite(limit))
    throw new Error('deepl usage')
  const end =
    typeof usage.end_time === 'string' &&
    !Number.isNaN(Date.parse(usage.end_time))
      ? usage.end_time.slice(0, 10)
      : null
  return { left: Math.max(0, limit - used), renews: end }
}

/** Whether DeepL's Free API takes the key, and how much of the month it
 * used (#2133): the check before a Casa keeps it and the Casa's live
 * status. A Pro key is refused there, as the Casa uses the Free API. */
export async function deeplStatus(
  key: string,
  signal: AbortSignal,
): Promise<ServiceStatus<DeeplUsage>> {
  const reply = await fetch(
    (process.env.FILMES_DEEPL_URL ?? 'https://api-free.deepl.com/') +
      'v2/usage',
    {
      headers: { authorization: 'DeepL-Auth-Key ' + key },
      // A redirect would carry the key elsewhere.
      redirect: 'error',
      signal,
    },
  )
  if (reply.status === 401 || reply.status === 403) return { state: 'refused' }
  // Never the key in the error: only the status.
  if (!reply.ok) throw new Error('deepl usage ' + reply.status)
  const usage = (await reply.json()) as {
    character_count?: unknown
    character_limit?: unknown
  }
  const used = Number(usage.character_count)
  const limit = Number(usage.character_limit)
  if (!Number.isFinite(used) || !Number.isFinite(limit))
    throw new Error('deepl usage')
  return { state: 'active', detail: { used, limit } }
}

/** The texts in `target`, in the same order. They are a cue's lines as
 * WebVTT keeps them: `<i>` and the entities survive (`tag_handling`). */
export async function deeplTranslate(
  key: string,
  texts: readonly string[],
  target: string,
): Promise<string[]> {
  const batches: (readonly string[])[] = []
  for (let at = 0; at < texts.length; at += BATCH)
    batches.push(texts.slice(at, at + BATCH))
  const done: string[][] = Array.from({ length: batches.length }, () => [])
  let next = 0
  async function worker() {
    while (next < batches.length) {
      const at = next++
      const reply = (await ask(key, 'v2/translate', {
        text: batches[at],
        source_lang: 'EN',
        target_lang: target,
        tag_handling: 'html',
        preserve_formatting: true,
      })) as { translations?: { text?: unknown }[] }
      const out = (reply.translations ?? []).map((t) =>
        typeof t.text === 'string' ? t.text : '',
      )
      if (out.length !== batches[at]!.length) throw new Error('deepl count')
      done[at] = out
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, batches.length) }, worker),
  )
  return done.flat()
}
