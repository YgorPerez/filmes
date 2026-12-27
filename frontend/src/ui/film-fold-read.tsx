import { reportFailure } from '@filmes/finder/failure-report'
import { RELEASES } from '@filmes/finder/release-dates'
import {
  type QueryKey,
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Button, PendingLine } from './ds/button'
import { FoldRow } from './ds/fold-row'
import { usePageClient } from './page-client'

/** A closed section of a title's page whose list is read when it opens
 * (#3812, #3815). */
export function FoldRead<T, K extends QueryKey>({
  title,
  failed,
  query,
  children,
}: {
  title: string
  /** What it says when the read failed, over "Tentar de novo". */
  failed: string
  query: UseQueryOptions<T, Error, T, K>
  children: (data: T) => ReactNode
}) {
  const [opened, setOpened] = useState(false)
  const read = useQuery({ ...query, enabled: opened }, usePageClient())
  return (
    <FoldRow summary={title} onOpen={() => setOpened(true)}>
      <ReadBody failed={failed} read={read}>
        {children}
      </ReadBody>
    </FoldRow>
  )
}

/** A closed section of a title's page that asks for its list when it opens,
 * and says in a line that it is on its way, came empty or failed. One that
 * failed is asked again when she opens it again. */
export function AskedFold<T>({
  id,
  words,
  ask,
  className,
  note,
  width,
  children,
}: {
  /** For a link to the section (`#id`). */
  id?: string
  words: Readonly<Record<'title' | 'none' | 'failed' | 'loading', string>>
  /** Null when the server failed. */
  ask: () => Promise<readonly T[] | null>
  className?: string
  /** The size of that line. */
  note: string
  /** Of the line while the list is on its way. */
  width?: string
  children: (list: readonly T[]) => ReactNode
}) {
  const [asked, setAsked] = useState<
    readonly T[] | 'idle' | 'loading' | 'failed'
  >('idle')
  const open = () => {
    if (asked !== 'idle' && asked !== 'failed') return
    setAsked('loading')
    ask().then(
      (list) => setAsked(list ?? 'failed'),
      (error: unknown) => {
        reportFailure({ operation: 'page', error })
        setAsked('failed')
      },
    )
  }
  return (
    <FoldRow id={id} summary={words.title} onOpen={open}>
      <div className={className}>
        {typeof asked === 'object' && asked.length > 0 ? (
          children(asked)
        ) : (
          <p role="status" className={`${note} text-fg-2`}>
            {typeof asked === 'object' ? (
              words.none
            ) : asked === 'failed' ? (
              words.failed
            ) : (
              <PendingLine label={words.loading} width={width} />
            )}
          </p>
        )}
      </div>
    </FoldRow>
  )
}

/** What was read, or that it is on its way, or that it failed and she can ask
 * again. Asked again, the button stays while it reads, and what comes takes
 * the focus it had: by the keyboard she never goes back to the page's top. */
export function ReadBody<T>({
  failed,
  read: { data, isError, refetch },
  children,
}: {
  failed: string
  read: Pick<UseQueryResult<T>, 'data' | 'isError' | 'refetch'>
  children: (data: T) => ReactNode
}) {
  const [retried, setRetried] = useState(false)
  if (data !== undefined)
    return retried ? <Came>{children(data)}</Came> : children(data)
  const reading = (
    <p role="status" className="text-caption text-fg-2">
      <PendingLine label={RELEASES.loading} />
    </p>
  )
  if (!isError && !retried) return reading
  function handleAgain() {
    if (!isError) return
    setRetried(true)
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
        {RELEASES.again}
      </Button>
    </div>
  )
}

/** What came after "Tentar de novo". The button that had the focus is gone:
 * the focus comes here, unless she has taken it elsewhere. */
function Came({ children }: { children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const { activeElement, body } = document
    if (activeElement === null || activeElement === body)
      place.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div ref={place} tabIndex={-1} className="outline-none">
      {children}
    </div>
  )
}
