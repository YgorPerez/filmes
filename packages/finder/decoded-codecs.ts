// What a browser decodes as it is (#2575), by the names the resolver ranks
// files with. Apart from the player: the page of a TV asks it too (#4025).

import { DOLBY_VISION } from './picture-conversion'

const DECODED: [name: string, type: string, kind: 'video' | 'audio'][] = [
  ['H.264', 'video/mp4; codecs="avc1.640028"', 'video'],
  ['HEVC', 'video/mp4; codecs="hvc1.1.6.L120.90"', 'video'],
  ['AV1', 'video/mp4; codecs="av01.0.08M.08"', 'video'],
  ['VP9', 'video/webm; codecs="vp09.00.40.08"', 'video'],
  ['VP8', 'video/webm; codecs="vp8"', 'video'],
  ['DV', `video/mp4; codecs="${DOLBY_VISION}"`, 'video'],
  ['AC-3', 'audio/mp4; codecs="ac-3"', 'audio'],
  ['E-AC-3', 'audio/mp4; codecs="ec-3"', 'audio'],
  ['MP3', 'audio/mpeg', 'audio'],
  ['FLAC', 'audio/mp4; codecs="flac"', 'audio'],
  ['Vorbis', 'audio/webm; codecs="vorbis"', 'audio'],
]

export function decodedCodecs(probe: HTMLVideoElement) {
  const can = DECODED.filter(([, type]) => probe.canPlayType(type) !== '')
  const of = (kind: 'video' | 'audio') =>
    can.filter((d) => d[2] === kind).map(([name]) => name)
  return { video: of('video'), audio: of('audio') }
}
