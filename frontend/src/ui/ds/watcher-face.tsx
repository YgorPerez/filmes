import { Avatar } from './avatar'
import type { ProfileFace } from './profile-menu-props'

// Whoever watches, as her Avatar (#3674): `bar`, the 32px face at the top of the page; without it, the 56px one of the
// menu it opens. One with no Avatar of her own has her initial.

export function WatcherFace({
  face: { name, avatar },
  bar = false,
}: {
  face: ProfileFace
  bar?: boolean
}) {
  return (
    <Avatar
      bar={bar}
      medium={!bar}
      person={{
        name,
        initial: avatar?.initial ?? name.slice(0, 1),
        color: avatar?.color ?? 1,
        ...(avatar?.id && { id: avatar.id }),
      }}
    />
  )
}
