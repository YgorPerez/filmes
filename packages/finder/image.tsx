import {
  Image as NativeImage,
  type ImageProps as NativeImageProps,
} from 'react-native'
import { usePictureArrival } from './picture-arrival'

/** Every picture of the app (#3416), there from its first frame. React Native
 * fades in over 300 ms each one that is not in memory, the APK's own and those
 * kept on disk too: at launch the logo, the tabs and Início's poster were dim
 * behind words already full. It says to nobody whether one came from the disk
 * or the network, so none fades: one from the network lands on the surface its
 * frame already has. The one exception is a page the TV dissolves into
 * (#3958), whose pictures come after its words: Android fades them, and never
 * one it has in memory. The APK's own icons are part of the words. */
export function Image(props: NativeImageProps) {
  const arrival = usePictureArrival()
  const { source } = props
  const remote =
    typeof source === 'object' &&
    'uri' in source &&
    !!source.uri?.startsWith('http')
  return <NativeImage fadeDuration={remote ? arrival : 0} {...props} />
}

export function prefetchPicture(uri: string) {
  return NativeImage.prefetch(uri)
}
