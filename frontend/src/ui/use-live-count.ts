import type { Uncounted, RequestCount } from '#/content/session-request'
import {
  sessionCountSubmit,
  sessionEditCountSubmit,
} from '#/content/session-mutations'
import { useEffect, useState } from 'react'

const number = (n: number) => n.toLocaleString('pt-BR')

type Noun = { one: string; many: string; none: string; few: string }

const FILMS: Noun = {
  one: 'filme',
  many: 'filmes',
  none: 'Nenhum filme',
  few: 'poucos filmes',
}
const SHOWS: Noun = {
  one: 'série',
  many: 'séries',
  none: 'Nenhuma série',
  few: 'poucas séries',
}

export const nounOf = (show: boolean) => (show ? SHOWS : FILMS)

/** "os serviços, a idade da criança e o Parecido". */
const listed = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** "A, B ou C", for the steps to loosen. */
const either = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ou ${items.at(-1)}`

export const LIVE_COUNT = {
  /** "312 filmes passam", "1 série passa", "Nenhum filme passa". */
  passing: (n: number, noun: Noun) =>
    n === 0
      ? `${noun.none} passa`
      : n === 1
        ? `1 ${noun.one} passa`
        : `${number(n)} ${noun.many} passam`,
  /** What the number leaves out, after it. */
  without: (parts: readonly Uncounted[]) =>
    parts.length === 0
      ? ''
      : `, sem contar ${listed(parts.map((part) => LIVE_COUNT.parts[part]))}`,
  parts: {
    services: 'os serviços',
    child: 'a idade da criança',
    themes: 'os temas tirados',
    lists: 'as listas de vocês',
    similar: 'o Parecido',
  } satisfies Record<Uncounted, string>,
  /** The count the engine could not give. */
  unknown: 'Não deu para contar os filmes agora.',
  /** Few pass: fewer than the list asks, or under the floor. */
  few: (n: number, asked: number, noun: Noun) =>
    n === 0
      ? `Assim não sobra ${noun.none.toLowerCase()}.`
      : n < asked
        ? `Sobram ${noun.few}: só ${number(n)}, e a lista pede ${number(asked)}.`
        : `Sobram ${noun.few}: só ${number(n)}.`,
  /** The steps to loosen, by their summary's word. */
  loosen: (steps: readonly string[]) =>
    steps.length === 0 ? '' : ` Afrouxe ${either(steps)}.`,
} as const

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
