// What a Fonte de reprodução is, read from the text an addon gives a torrent
// (#2046): the release name, the video codec, HDR and Dolby Vision, the size
// and the audio's channel layout. Torrentio, MediaFusion and Comet print it
// in their own ways; what none of them says stays unknown.

export type Release = {
  /** The release name, as the uploader wrote it. */
  release?: string
  codec?: 'AV1' | 'HEVC' | 'H.264'
  /** Dolby Vision (`DV`) first, then the HDR format: `HDR10+`, `HDR10` or
   * `HDR`. */
  hdr?: string[]
  /** In bytes. */
  size?: number
  /** `2.0`, `5.1`, `7.1`... */
  channels?: string
  /** The audio codec the release names (#2575): a browser may need to
   * convert Dolby audio, and cannot play DTS or TrueHD. */
  audioCodec?: AudioCodec
  /** The site the addon found the torrent on (ThePirateBay, Comando...). */
  site?: string
}

export type AudioCodec = 'TrueHD' | 'DTS' | 'E-AC-3' | 'AC-3' | 'Opus' | 'AAC'
const AUDIO_CODECS: [RegExp, AudioCodec][] = [
  [/\btrue-?hd\b/i, 'TrueHD'],
  [/\bdts(?:\b|-|hd|x)/i, 'DTS'],
  [/\b(?:e-?ac-?3|ddp|dd\+|dolby digital plus)/i, 'E-AC-3'],
  [/\b(?:ac-?3|dd(?=\d|\b)|dolby digital)/i, 'AC-3'],
  [/\bopus\b/i, 'Opus'],
  [/\baac/i, 'AAC'],
]
const audioCodecOf = (text: string) =>
  AUDIO_CODECS.find(([pattern]) => pattern.test(text))?.[1]

function codecOf(text: string): Release['codec'] {
  if (/\bav1\b/i.test(text)) return 'AV1'
  if (/\b(?:[xh][ .]?265|hevc)\b/i.test(text)) return 'HEVC'
  if (/\b(?:[xh][ .]?264|avc)\b/i.test(text)) return 'H.264'
}

/** Dolby Vision first, then the most precise HDR format named. */
export function hdrFormats(names: readonly string[]) {
  const found = new Set(names)
  const hdr = ['HDR10+', 'HDR10', 'HDR'].find((f) => found.has(f))
  const all = [...(found.has('DV') ? ['DV'] : []), ...(hdr ? [hdr] : [])]
  return all.length ? all : undefined
}

function hdrOf(text: string) {
  const names = []
  if (/\b(?:DV|DoVi)\b|dolby[ .]?vision/i.test(text)) names.push('DV')
  if (/\bHDR10(?:\+|plus)/i.test(text)) names.push('HDR10+')
  else if (/\bHDR10\b/i.test(text)) names.push('HDR10')
  else if (/\bHDR\b/i.test(text)) names.push('HDR')
  return hdrFormats(names)
}

const SIZE = /(?:💾|📦)\s*(\d+(?:[.,]\d+)?)\s*([KMGT])i?B\b/iu
const UNITS = { K: 1, M: 2, G: 3, T: 4 }

function sizeOf(text: string) {
  const [, amount, unit] = SIZE.exec(text) ?? []
  if (!amount) return
  const power = UNITS[unit.toUpperCase() as keyof typeof UNITS]
  return Math.round(Number(amount.replace(',', '.')) * 1024 ** power)
}

/** The channel layout: `5.1`, `7.1 ch`, `DDP2 0`, `6CH`. Sizes are taken out
 * first: "3.1 GB" is no layout. */
function channelsOf(text: string) {
  const plain = text.replace(new RegExp(SIZE.source, 'giu'), ' ')
  const layout = /(?<![\d,])([12567])[ .]([01])(?!\d)/
  const found = layout.exec(plain)
  if (found) return found[1] + '.' + found[2]
  const counted = /\b([268])CH\b/i.exec(plain)?.[1]
  if (counted) return { 2: '2.0', 6: '5.1', 8: '7.1' }[counted]
}

function siteOf(text: string) {
  return /(?:⚙️|🔗|🔎)\s*([^\n]+?)\s*$/mu.exec(text)?.[1]
}

/** The release name: the first line of the addon's text, unless that line
 * is only its tags (MediaFusion's), then the file's name. */
function releaseOf(about: string, filename?: string) {
  const first = about
    .split('\n')[0]
    .replace(/^📄\s*/u, '')
    .trim()
  return /^[\p{L}\p{N}[(]/u.test(first) ? first : filename
}

/** What `about` (the stream's title or description) and its label say of a
 * torrent. */
export function releaseInfo(
  label: string,
  about: string,
  filename?: string,
): Release {
  const all = [label, about, filename ?? ''].join('\n')
  return {
    release: releaseOf(about, filename),
    codec: codecOf(all),
    hdr: hdrOf(all),
    size: sizeOf(all),
    channels: channelsOf(all),
    audioCodec: audioCodecOf(all),
    site: siteOf(about),
  }
}
