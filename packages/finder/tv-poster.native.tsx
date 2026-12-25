import { Image } from 'expo-image'

/** A shelf's poster on the TV, by expo-image (#3480): a trial, to hold less
 * picture memory than React Native's in long rows. It looks as `Image` does:
 * decoded at the size it comes in, with no fade, and `onError` leaves the
 * title in its place (`PosterArt`). `PosterGlide.kt` keeps it on disk. */
export function TvPoster({
  uri,
  onError,
}: {
  uri: string
  onError: () => void
}) {
  return (
    <Image
      source={uri}
      // Another title's poster goes before this one comes.
      recyclingKey={uri}
      allowDownscaling={false}
      onError={onError}
      style={{ width: '100%', height: '100%' }}
    />
  )
}
