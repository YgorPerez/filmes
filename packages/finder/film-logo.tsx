// The title as the film draws it (#3959), where the typed one goes.
import { useEffect, useState, type ReactNode } from 'react'
import { reportFailure } from './failure-report'
import { FinderDevice } from './device'
import { Image } from './image'

type Logo = {
  readonly uri: string
  readonly width: number
  readonly height: number
}

/** The last ones read, so a card she comes back to opens on its logo; null
 * for one that would not read. */
const kept = new Map<string, Logo | null>()
const KEPT = 40

async function read(url: string) {
  const answer = (await FinderDevice.logo(url)) as string | null
  const logo = answer === null ? null : (JSON.parse(answer) as Logo)
  kept.set(url, logo)
  for (const oldest of kept.keys()) {
    if (kept.size <= KEPT) break
    kept.delete(oldest)
  }
  return logo
}

function useLogo(url: string | null | undefined) {
  const [last, setLast] = useState<{ url: string; logo: Logo | null }>()
  useEffect(() => {
    if (!url || kept.has(url)) return
    let shown = true
    read(url).then(
      (logo) => {
        if (shown) setLast({ url, logo })
      },
      // Like any picture that does not come: the typed title stays, and the
      // next time she opens the title asks again.
      (error) => reportFailure({ operation: 'page', code: 'logo_load', error }),
    )
    return () => {
      shown = false
    }
  }, [url])
  if (!url) return null
  return last?.url === url ? last.logo : kept.get(url)
}

/** The logo as large as `room` lets it be. `children`, the typed title, stands
 * until it is read, and for good without one or with one that did not come or
 * would not read (`FilmLogo.kt`). It says nothing to a screen reader: what
 * holds it carries the title in Portuguese as its name. */
export function FilmLogo({
  url,
  room,
  backgroundColor,
  children,
}: {
  url: string | null | undefined
  room: { readonly width: number; readonly height: number }
  backgroundColor?: string
  children: ReactNode
}) {
  const logo = useLogo(url)
  const [broken, setBroken] = useState<string>()
  if (!logo || !room.width || broken === url) return children
  const scale = Math.min(room.width / logo.width, room.height / logo.height)
  return (
    <Image
      testID="film-logo"
      accessible={false}
      source={{ uri: logo.uri }}
      resizeMode="contain"
      onError={() => {
        setBroken(url ?? undefined)
        reportFailure({ operation: 'page', code: 'logo_decode' })
      }}
      style={{
        backgroundColor,
        width: logo.width * scale,
        height: logo.height * scale,
      }}
    />
  )
}
