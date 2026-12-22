import { ToastAndroid } from 'react-native'

/** What the app says without asking anything (#2871): Android's toast, on
 * the phone and the TV. It cuts at two lines, so keep the words short. */
export function toast(words: string) {
  ToastAndroid.show(words, ToastAndroid.LONG)
}
