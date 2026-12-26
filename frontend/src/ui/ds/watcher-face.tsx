import { Avatar } from './avatar'
import { cx } from './cx'
import type { MenuFace } from './profile-menu-props'

// Whoever watches, as her Avatar (#3674): `tab`, the 24px face in the phone's Você tab (#3685); `bar`, the 32px one at
// the top of a wide page; without them, the 56px one of the menu it opens. One with no Avatar of her own has her
// initial.

type FaceSize = { bar?: boolean; tab?: boolean }

export function WatcherFace({
  face: { name, avatar },
  bar = false,
  tab = false,
}: FaceSize & { face: MenuFace }) {
  return (
    <Avatar
      named
      bar={bar}
      medium={!bar && !tab}
      person={{
        name,
        initial: avatar?.initial ?? name.slice(0, 1),
        color: avatar?.color ?? 1,
        ...(avatar?.id && { id: avatar.id }),
      }}
    />
  )
}

/** Up to three of who watches, one over the other. */
export function WatcherFaces({
  viewers,
  className,
  ...size
}: FaceSize & { viewers: readonly MenuFace[]; className?: string }) {
  return (
    <span className={cx('flex -space-x-1.5', className)}>
      {viewers.slice(0, 3).map((viewer) => (
        <WatcherFace key={viewer.person} {...size} face={viewer} />
      ))}
    </span>
  )
}
