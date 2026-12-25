import { Image } from './image'

/** A shelf's poster on the TV, where there is no app: the stories and the site
 * have no native views to give (`tv-poster.native.tsx`). */
export function TvPoster({
  uri,
  onError,
}: {
  uri: string
  onError: () => void
}) {
  return <Image source={{ uri }} onError={onError} className="size-full" />
}
