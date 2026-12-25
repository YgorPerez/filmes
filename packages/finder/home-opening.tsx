// Início on its way: its skeleton, with Sessão de hoje where it will be.
import { useEffect, useState } from 'react'
import { device, homeSessions, lastLaunch } from './app-device'
import { PageSkeleton } from './page-skeleton'
import { sessionExpected } from './session-expected'

const expected = sessionExpected(homeSessions, lastLaunch)

export function HomeOpening({
  poster,
  person,
  asOwn = false,
  group = false,
}: {
  poster: number
  /** Whose Início it is, once that is known. */
  person?: string
  asOwn?: boolean
  /** A group's always opens on the Sessão it has together. */
  group?: boolean
}) {
  const [session, setSession] = useState(() =>
    expected.now(person === undefined ? undefined : { person, asOwn }),
  )
  useEffect(() => {
    let current = true
    void expected
      .recalled(person === undefined ? undefined : { person, asOwn })
      .then((tonight) => {
        if (current) setSession(tonight)
      })
    return () => {
      current = false
    }
  }, [person, asOwn])
  return (
    <PageSkeleton
      shape="home"
      poster={poster}
      tv={device.television}
      session={group || session}
    />
  )
}
