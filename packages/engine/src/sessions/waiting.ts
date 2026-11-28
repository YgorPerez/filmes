// What a guest sends through the Link da Sessão that becomes taste only with
// the Dono's yes, the Perguntas par a par's answers (#181), a guest's Vi e
// gostei / Vi e não gostei (#378) and Já vi, mas reveria (#401) and the
// Escolha de grupo (#415), waits in a list of the Session's frontmatter until
// she records or discards it, stamped `recorded_on` or `discarded_on`. Each
// kind is one `waitingList`; `discardWaitingAnswers` (`pairwise.ts`) lists
// them all.

import {
  isMapping,
  isSequence,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'

/** Still waiting for the Dono: neither recorded nor discarded. */
export const awaitsOwner = (item: {
  readonly recorded_on?: unknown
  readonly discarded_on?: unknown
}): boolean => item.recorded_on === undefined && item.discarded_on === undefined

/** How the Dono settled an item. */
export type WaitingMark = 'recorded_on' | 'discarded_on'

/** One kind of answer that waits in the Session's `key:` list. */
export interface WaitingList<T> {
  /** The list as stored, a fresh copy, oldest first. */
  readonly items: (front: YamlMapping) => YamlValue[]
  /** Each item that reads as `T`, with its place in the list. */
  readonly entries: (front: YamlMapping) => ReadonlyArray<readonly [number, T]>
  /** The items still waiting for the Dono, with their places. */
  readonly waiting: (front: YamlMapping) => ReadonlyArray<readonly [number, T]>
  /** Adds items at the end of the list. */
  readonly append: (
    front: Map<string, YamlValue>,
    added: ReadonlyArray<YamlValue>,
  ) => void
  /** Stamps the items at `indexes` with `mark` on `today`. */
  readonly settle: (
    front: Map<string, YamlValue>,
    indexes: ReadonlyArray<number>,
    mark: WaitingMark,
    today: string,
  ) => void
  /** Discards every item that waits (the Session is going away). */
  readonly discardAll: (front: Map<string, YamlValue>, today: string) => void
}

/** The list under `key`: `read` takes an item to `T` (or undefined to
 * leave it out) and `waits` says which still wait, `awaitsOwner` unless
 * the kind waits for less. */
export const waitingList = <T extends object>(
  key: string,
  read: (item: unknown) => T | undefined,
  waits: (item: T) => boolean = awaitsOwner,
): WaitingList<T> => {
  const items = (front: YamlMapping): YamlValue[] => {
    const list = front.get(key)
    return pyTruthy(list) && isSequence(list) ? [...list] : []
  }
  const entries = (front: YamlMapping) =>
    items(front).flatMap((item, index) => {
      const value = isMapping(item) ? read(yamlToJson(item)) : undefined
      return value === undefined ? [] : [[index, value] as const]
    })
  const waiting = (front: YamlMapping) =>
    entries(front).filter(([, value]) => waits(value))
  const settle: WaitingList<T>['settle'] = (front, indexes, mark, today) => {
    if (indexes.length === 0) return
    const list = items(front)
    for (const index of indexes)
      list[index] = new Map([...(list[index] as YamlMapping), [mark, today]])
    front.set(key, list)
  }
  return {
    items,
    entries,
    waiting,
    append: (front, added) => {
      if (added.length > 0) front.set(key, [...items(front), ...added])
    },
    settle,
    discardAll: (front, today) =>
      settle(
        front,
        waiting(front).map(([index]) => index),
        'discarded_on',
        today,
      ),
  }
}
