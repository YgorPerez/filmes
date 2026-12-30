// SubRip to WebVTT, the one format both players read beside the video: the
// browser's <track> and Media3's side-loaded subtitles.

const TIMING =
  /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/

const stamp = (h: string, m: string, s: string, ms: string) =>
  `${h.padStart(2, '0')}:${m}:${s}.${ms.padEnd(3, '0')}`

/** What WebVTT keeps of a SubRip line: its italics, bold and underline; not
 * the `<font>` tags nor the ASS positioning (`{\an8}`) some files carry. */
const cueText = (line: string) =>
  line
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?font[^>]*>/gi, '')
    .replace(/&(?![a-z]+;|#\d+;)/gi, '&amp;')

function cue(block: string) {
  const lines = block.split('\n')
  const at = lines.findIndex((line) => TIMING.test(line))
  if (at < 0) return null
  const [, ...t] = TIMING.exec(lines[at]!)!
  const text = lines
    .slice(at + 1)
    .map(cueText)
    .filter((line) => line.trim())
  if (!text.length) return null
  const timing = `${stamp(t[0]!, t[1]!, t[2]!, t[3]!)} --> ${stamp(t[4]!, t[5]!, t[6]!, t[7]!)}`
  return timing + '\n' + text.join('\n')
}

/** The file as WebVTT, or null when it has no cue: not a subtitle we read. */
export function toVtt(file: string): string | null {
  const text = file.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (text.startsWith('WEBVTT')) {
    // WebVTT also permits minute-only timestamps and cue settings.
    const timed =
      /^(?:\d+:)?\d{2}:\d{2}\.\d{3}[ \t]+-->[ \t]+(?:\d+:)?\d{2}:\d{2}\.\d{3}[^\n]*\n[ \t]*\S/m
    return timed.test(text) ? text : null
  }
  const cues = text
    .split(/\n\s*\n/)
    .map(cue)
    .filter((c) => c !== null)
  return cues.length ? 'WEBVTT\n\n' + cues.join('\n\n') + '\n' : null
}

const VTT_TIME = /(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}/
const VTT_TIMING = new RegExp(
  '^(' +
    VTT_TIME.source +
    ')[ \\t]+-->[ \\t]+(' +
    VTT_TIME.source +
    ')(?:[ \\t]|$)',
)

const seconds = (time: string) =>
  time.split(':').reduce((total, part) => total * 60 + Number(part), 0)

function inlineCue(block: string) {
  const lines = block.split('\n')
  const first = lines[0]!
  if (/^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(first)) return null
  // A cue may have one identifier before its timing.
  const at = first.includes('-->') ? 0 : 1
  const timing = VTT_TIMING.exec(lines[at] ?? '')
  if (!timing || seconds(timing[2]!) <= seconds(timing[1]!)) return null
  // Rebuild from dialogue only. Headers, identifiers, settings, styles,
  // comments and voice labels can contain provider credentials.
  const text = lines
    .slice(at + 1)
    .join('\n')
    .trimEnd()
    .replace(/<(?!\/?(?:i|b|u)>)[^<>]*>/gi, '')
    .split('\n')
    .filter((line) => line.replace(/<[^<>]*>/g, '').trim())
  if (!text.length) return null
  return { timing: timing[1] + ' --> ' + timing[2], text: text.join('\n') }
}

/** Inline tracks must have a playable cue before we list them. */
export function inlineVtt(file: string, sensitive: (text: string) => boolean) {
  const vtt = toVtt(file)
  if (!vtt || !/^WEBVTT(?:[ \t]|\n)/.test(vtt)) return { reason: 'malformed' }
  const blocks = vtt.split(/\n{2,}/)
  const cues = blocks
    .slice(1)
    .map(inlineCue)
    .filter((cue) => cue !== null)
  if (!cues.length) return { reason: 'malformed' }
  if (sensitive(cues.map((cue) => cue.text).join('\n')))
    return { reason: 'sensitive' }
  const body = cues.map((cue) => cue.timing + '\n' + cue.text).join('\n\n')
  return { vtt: 'WEBVTT\n\n' + body + '\n' }
}
