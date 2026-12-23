// What she marked on the Cartaz and has not sent (#2957): the rows, the limits
// list and Clima write on one draft, and one button sends it.
import { useRef, useState } from 'react'
import type { SessionAccess } from './session-access'
import type {
  BillboardChange,
  BillboardMark,
  RequestChange,
  SessionView,
} from './session-view'

export type Editor = NonNullable<SessionView['editor']>
type Status = 'sending' | 'failed' | 'saved' | 'refresh'

const NO_MARK: BillboardMark = { swap: false, ratings: {} }

const isMarked = (mark: BillboardMark) =>
  mark.swap || Object.keys(mark.ratings).length > 0

const hasMarks = (pending: BillboardChange, editor: Editor) =>
  !!pending.bringBack?.length ||
  Object.values(pending.marks).some(isMarked) ||
  editor.choices.some(
    (m) => pending.moods.includes(m) !== editor.moods.includes(m),
  )

/** What a row says of its film's mark until she sends it. */
export const markNote = (mark: BillboardMark) =>
  isMarked(mark)
    ? [
        mark.swap && 'Trocar',
        Object.keys(mark.ratings).length > 0 && 'Já vi',
        'falta enviar',
      ]
        .filter(Boolean)
        .join(' · ')
    : undefined

export type BillboardDraft = ReturnType<typeof useBillboardDraft>

/** The draft of `view`'s list. It belongs to one version and one Pessoa: a
 * new list starts without marks. */
export function useBillboardDraft(
  view: SessionView,
  editor: Editor,
  access: Pick<SessionAccess, 'edit'>,
  again: () => Promise<void>,
) {
  const key = editor.person + ':' + editor.version
  const [kept, keep] = useState<{ key: string; change: BillboardChange }>()
  const [status, set] = useState<Status>()
  const busy = useRef(false)
  const pending =
    kept?.key === key
      ? kept.change
      : {
          session: view.id,
          version: editor.version,
          marks: {},
          moods: editor.moods,
        }
  const change = (next: Partial<BillboardChange>) => {
    set(undefined)
    keep({ key, change: { ...pending, ...next } })
  }
  const refresh = () =>
    again().then(
      () => set('saved'),
      () => set('refresh'),
    )
  /** Whether it was saved; what she marked stays when it was not. */
  const save = async (edit: BillboardChange | RequestChange) => {
    if (busy.current) return false
    busy.current = true
    set('sending')
    try {
      await access.edit(edit)
      keep(undefined)
      await refresh()
      busy.current = false
      return true
    } catch {
      set('failed')
      busy.current = false
      return false
    }
  }
  return {
    status,
    pending,
    marked: hasMarks(pending, editor),
    markOf: (film: string) => pending.marks[film] ?? NO_MARK,
    mark: (film: string, mark: BillboardMark) =>
      change({ marks: { ...pending.marks, [film]: mark } }),
    change,
    save,
    send: () => save(pending),
    refresh,
    discard: () => {
      set(undefined)
      keep(undefined)
    },
  }
}
