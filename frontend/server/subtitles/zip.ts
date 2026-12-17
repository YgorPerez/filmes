import { inflateRawSync } from 'node:zlib'

// Subdl and SubSource send a subtitle inside a ZIP (#1956): this reads its
// subtitle files, stored or deflated, from the central directory, and their
// text in UTF-8 or, failing that, the Windows-1252 most Brazilian subtitles
// are written in.

const SUBTITLE = /\.(srt|vtt)$/i
const LIMIT = 16 * 1024 * 1024

/** A subtitle file's text: UTF-8 when it is, else Windows-1252. */
function subtitleText(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** The subtitle files in the ZIP, by name, in its order; none when it is not
 * one. */
export function zipSubtitles(
  zip: Uint8Array,
): { name: string; text: string }[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let end = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i
      break
    }
  if (end < 0) return []
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const found: { name: string; text: string }[] = []
  for (let n = 0; n < count && at + 46 <= zip.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break
    const method = view.getUint16(at + 10, true)
    const packed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const skip =
      nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = subtitleText(zip.subarray(at + 46, at + 46 + nameLength))
    at += 46 + skip
    if (!SUBTITLE.test(name) || size > LIMIT || local + 30 > zip.length)
      continue
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true)
    const data = zip.subarray(start, start + packed)
    try {
      const bytes =
        method === 0 ? data : method === 8 ? inflateRawSync(data) : null
      if (bytes) found.push({ name, text: subtitleText(bytes) })
    } catch {
      // A broken entry: the others may still serve.
    }
  }
  return found
}

/** The file for the episode (`S02E03`, `2x03`) in a season's ZIP, else the
 * first; any first for a film. */
export function chosenFile(
  files: { name: string; text: string }[],
  episode?: { season: number; episode: number },
) {
  if (!episode) return files[0]
  return files.find((f) => namesEpisode(f.name, episode)) ?? files[0]
}

const EPISODE_CODES = /(?:^|\D)(?:s(\d+)[ ._-]*e(\d+)|(\d+)x(\d+))(?!\d)/gi

/** Whether a release or file name names the episode (`S02E03`, `2x03`). */
export function namesEpisode(
  name: string,
  { season, episode }: { season: number; episode: number },
) {
  return [...name.matchAll(EPISODE_CODES)].some(
    ([, s1, e1, s2, e2]) =>
      Number(s1 ?? s2) === season && Number(e1 ?? e2) === episode,
  )
}

/** `#2:3` after a source names its episode; nothing for a film. */
export const episodeMark = (query: { season?: number; episode?: number }) =>
  query.season && query.episode ? `#${query.season}:${query.episode}` : ''

/** The source without its mark, and the episode the mark names. */
export function marked(source: string) {
  const [bare = '', mark] = source.split('#')
  const [season, episode] = (mark ?? '').split(':').map(Number)
  return {
    bare,
    episode: season && episode ? { season, episode } : undefined,
  }
}
