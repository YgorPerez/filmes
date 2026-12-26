import { RELEASES } from '@filmes/finder/release-dates'
import {
  type QueryKey,
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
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

/** What was read, or that it is on its way, or that it failed and she can ask
 * again. */
export function ReadBody<T>({
  failed,
  read: { data, isError, refetch },
  children,
}: {
  failed: string
  read: Pick<UseQueryResult<T>, 'data' | 'isError' | 'refetch'>
  children: (data: T) => ReactNode
}) {
  if (data !== undefined) return children(data)
  return isError ? (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-body-m">{failed}</p>
      <Button variant="secondary" onClick={() => void refetch()}>
        {RELEASES.again}
      </Button>
    </div>
  ) : (
    <p role="status" className="text-caption text-fg-2">
      <PendingLine label={RELEASES.loading} />
    </p>
  )
}
