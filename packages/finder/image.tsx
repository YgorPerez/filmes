import {
  Image as NativeImage,
  type ImageProps as NativeImageProps,
} from 'react-native'

/** Every picture of the app (#3416), there from its first frame. React Native
 * fades in over 300 ms each one that is not in memory, the APK's own and those
 * kept on disk too: at launch the logo, the tabs and Início's poster were dim
 * behind words already full. It says to nobody whether one came from the disk
 * or the network, so none fades: one from the network lands on the surface its
 * frame already has. */
export function Image(props: NativeImageProps) {
  return <NativeImage fadeDuration={0} {...props} />
}
