// Who published a torrent, by its title: what ties a file to the one of the
// week before (#6362). A tag taken for a group would tie strangers, so a name
// in doubt has no group, and a file without one is refused.

/** Longer than any title of the sources, whose own limit is 255. */
export const LONGEST_TITLE = 300

// What a title says of the file, and no group is called by alone.
const TAGS = new Set(
  `web dl rip rips webrip webdl bd bdrip bdmv brrip bluray blu ray remux reenc
  encode dvd dvdrip hdtv tv hevc avc av1 vp9 xvid divx aac ac3 eac3 ddp dd dts
  hd ma truehd atmos flac opus mp3 pcm lpcm hdr hdr10 dv dovi sdr uhd fhd hi10
  hi10p main main10 dual multi multiple mixed audio audios dub dubs dubbed
  dubonly sub subs subbed subtitle subtitles softsub softsubs hardsub hardsubs
  multisub multisubs dualaudio multiaudio engsub engsubs raw raws eng english en
  jpn jap ja jp japanese por pt br ptbr portuguese dublado legendado esp spa es
  spanish latino lat castellano fre fra fr french vf vostfr ger deu de german
  ita it italian rus ru russian ara ar arabic chi zh chinese chs cht big5 kor ko
  korean hin hindi pol pl polish tur tr turkish vie vietnamese tha thai ind
  indonesian mkv mp4 cr amzn nf dsnp adn hidive hulu bili funi abema batch
  complete end final proper repack uncensored censored uncut ova oad ona special
  specials season series episode anime new index only mini minidual nc ncop nced
  www x h bit bits hi kbps anon anonymous unknown nogrp nogroup`.split(/\s+/),
)
const isTag = (word: string) =>
  TAGS.has(word) ||
  // 1080p, 10bit, 23, 5ch, x264, AAC2, v2, a checksum, 中配 (a dub).
  /^(?:\d+(?:bits?|[pki]|fps|ch|[mg]b)?|[xh]26[45]|(?:aac|ddp?|e?ac3|opus|flac|dts)\d+|v\d|[\da-f]{8}|\p{L}*[配語语幕])$/u.test(
    word,
  )

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** `text` as the name of a group, unless all of it is tags. */
function named(text: string) {
  const words = wordsOf(text)
  const name = words.join('')
  return words.every(isTag) || isTag(name) ? null : name
}

/** `title` without the extension and the brackets at its end. */
function withoutTail(title: string) {
  let rest = title
  for (;;) {
    rest = rest.trimEnd().replace(/\.(?:mkv|mp4)$/i, '')
    const open = { ')': '(', ']': '[' }[rest.at(-1) ?? '']
    if (!open) return rest
    rest = rest.slice(0, Math.max(0, rest.lastIndexOf(open)))
  }
}

/** The group, from `[Group] ...` or the whole end of `...x264-Some-Group`. */
export function releaseGroup(title: string) {
  if (title.length > LONGEST_TITLE) return null
  const [, first = ''] = /^\s*[[(]([^\])]*)[\])]/.exec(title) ?? []
  const leading = named(first)
  if (leading) return leading
  const words = withoutTail(title).split(/[\s.]+/)
  const last = words.at(-1) ?? ''
  const dash = last.indexOf('-')
  // The dash of a group comes after a tag. Any other is part of a word.
  const before = wordsOf(last.slice(0, dash) || (words.at(-2) ?? ''))
  if (dash < 0 || !before.length || !before.every(isTag)) return null
  const parts = last.slice(dash + 1).split('-')
  while (parts.length && !named(parts[0]!)) parts.shift()
  return named(parts.join('-'))
}
