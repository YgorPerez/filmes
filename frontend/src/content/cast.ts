// What the site and Finder's receiver on a Chromecast say to each other by (#4029). Read by the browser, by the
// receiver, which runs on an old Chromium, and by the server.

/** The Cast channel, which takes the frames of the live connection. */
export const CAST_CHANNEL = 'urn:x-cast:cloud.temestudo.finder'
/** What the receiver says it is to the server. */
export const CAST_RECEIVER = 'chromecast'
/** The page the receiver opens, registered with Google. */
export const CAST_PATH = '/receptor'

/** The code stays with the sender. Only references from the grant travel
 * back to it, never a URL or an engine command. */
export type MotorRequest = {
  type: 'motor'
  id: string
  media?: string
  track?: string
  at?: number
  more?: boolean
  timeout?: boolean
}
export type MotorReply = {
  type: 'motorReply'
  id: string
  info?: { duration: number; audio: { track: string; language: string }[] }
  data?: string
  done?: boolean
}
