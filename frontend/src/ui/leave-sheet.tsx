import { useBlocker } from '@tanstack/react-router'
import { useRef } from 'react'
import { Button } from './ds/button'
import { Sheet } from './ds/sheet'

// Leaving an editor with changes not saved (#968), asked in the room's
// sheet instead of the browser's `confirm` (#1044): "Continuar editando"
// keeps her on the page, "Sair sem salvar" goes where the link went. A
// reload or a closed tab is still the browser's question (`useBeforeUnload`
// of `kit/leave-guard.ts`): a page cannot draw that one.

export type LeaveWords = {
  title: string
  description: string
  stay: string
  leave: string
}

/** The sheet: the question, and the two ways out. */
export function LeaveSheet({
  open,
  words,
  onStay,
  onLeave,
}: {
  open: boolean
  words: LeaveWords
  onStay: () => void
  onLeave: () => void
}) {
  return (
    <Sheet
      open={open}
      onClose={onStay}
      title={words.title}
      description={words.description}
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onLeave}>
            {words.leave}
          </Button>
          <Button onClick={onStay}>{words.stay}</Button>
        </div>
      }
    >
      {null}
    </Sheet>
  )
}

/** The route's side, as `useLeaveQuestion`: `onUnsaved` goes to the
 * piece, which says whether it holds changes not saved; an app link to
 * another page then opens `sheet` first. A link to the same page (a
 * filter, a search) stays and keeps the changes. */
export function useLeaveSheet(words: LeaveWords) {
  const unsaved = useRef(false)
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      unsaved.current && next.pathname !== current.pathname,
    enableBeforeUnload: false,
    withResolver: true,
  })
  const onUnsaved = (value: boolean) => {
    unsaved.current = value
  }
  const asking = blocker.status === 'blocked'
  const sheet = (
    <LeaveSheet
      open={asking}
      words={words}
      onStay={() => {
        if (asking) blocker.reset()
      }}
      onLeave={() => {
        if (asking) blocker.proceed()
      }}
    />
  )
  return { onUnsaved, sheet }
}
