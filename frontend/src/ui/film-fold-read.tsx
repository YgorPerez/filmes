import { PREVIEW } from '@filmes/finder/preview-words'
import type { UseQueryResult } from '@tanstack/react-query'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Button, PendingLine } from './ds/button'

/** What was read, or that it is on its way, or that it failed and she can ask
 * again. Asked again, the button stays while it reads, and what comes takes
 * the focus it had: by the keyboard she never goes back to the page's top. */
export function ReadBody<T>({
  failed,
  read: { data, isError, refetch },
  waiting,
  onAgain,
  children,
}: {
  failed: string
  /** The shape of what comes, in place of the line, while it first reads. */
  waiting?: ReactNode
  read: Pick<UseQueryResult<T>, 'data' | 'isError' | 'refetch'>
  /** She asked again: for who puts what comes elsewhere, and the focus with
   * it (`takeFocus`). */
  onAgain?: () => void
  children: (data: T) => ReactNode
}) {
  const [retried, setRetried] = useState(false)
  if (data !== undefined)
    return retried ? <Came>{children(data)}</Came> : children(data)
  const reading = (
    <p role="status" className="text-caption text-fg-2">
      <PendingLine label={PREVIEW.loading} />
    </p>
  )
  if (!isError && !retried) return waiting ?? reading
  function handleAgain() {
    if (!isError) return
    setRetried(true)
    onAgain?.()
    void refetch()
  }
  return (
    <div className="flex flex-col items-start gap-2">
      {isError ? (
        <p role="alert" className="text-body-m">
          {failed}
        </p>
      ) : (
        reading
      )}
      <Button variant="secondary" aria-busy={!isError} onClick={handleAgain}>
        {PREVIEW.again}
      </Button>
    </div>
  )
}

/** Focuses `place` when what had the focus is gone, and nothing else took
 * it. */
export function takeFocus(place: HTMLElement | null) {
  const { activeElement, body } = document
  if (activeElement === null || activeElement === body)
    place?.focus({ preventScroll: true })
}

/** What came after "Tentar de novo". The button that had the focus is gone:
 * the focus comes here, unless she has taken it elsewhere. */
function Came({ children }: { children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => takeFocus(place.current), [])
  return (
    <div ref={place} tabIndex={-1} className="outline-none">
      {children}
    </div>
  )
}
