import { useState, type ReactNode } from 'react'

// Use the same title fallback when the catalog has no poster or an image fails.
export function PosterArt({
  src,
  title,
  image,
  lettering,
}: {
  src?: string | null
  title: string
  image: (uri: string, fail: () => void) => ReactNode
  lettering: (title: string) => ReactNode
}) {
  const [failed, setFailed] = useState<string>()
  return src && failed !== src
    ? image(src, () => setFailed(src))
    : lettering(title)
}

export type RowProps = { title: string; aside?: ReactNode; children: ReactNode }
export function CinemaRow({
  title,
  aside,
  children,
  heading,
  track,
  frame,
}: RowProps & {
  heading: (title: string, aside: ReactNode) => ReactNode
  track: (cards: ReactNode) => ReactNode
  frame: (content: ReactNode) => ReactNode
}) {
  return frame(
    <>
      {heading(title, aside)}
      {track(children)}
    </>,
  )
}
