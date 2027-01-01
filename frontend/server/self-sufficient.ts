// Whether a file plays by itself on the website (#3110): the browser opens the
// Real-Debrid link, which the page cannot read, and hears its first audio
// track. The Faixas do arquivo are the same for everyone; this answer is not,
// so it is worked out for each request and never kept.
import { CAST_HEIGHT, languageBase } from '@filmes/finder/source-details'
import type { Release } from './addons/release'
import type { FileTracks } from './file-tracks'
import type { Capabilities, RankedKey } from './sources'

/** What the listing says of a file. */
export type StatedRelease = Pick<
  Release,
  'release' | 'codec' | 'hdr' | 'audioCodec'
> & { filename?: string; resolution?: number; deep?: boolean }

/** The names of `file-tracks.ts`, in the words of `Capabilities`. */
const AUDIO: Record<string, string> = {
  aac: 'AAC',
  opus: 'Opus',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
  truehd: 'TrueHD',
  mp3: 'MP3',
  flac: 'FLAC',
  vorbis: 'Vorbis',
}
const VIDEO: Record<string, string> = {
  h264: 'H.264',
  hevc: 'HEVC',
  av1: 'AV1',
  vp9: 'VP9',
  vp8: 'VP8',
}
/** Only replace release hints with codecs the resolver recognises. Different
 * audio tracks can require different decoders, so no one of them rules out
 * the whole file. */
export function withTrackCodecs<S extends StatedRelease>(
  stream: S,
  tracks?: Pick<FileTracks, 'video' | 'audio'>,
): S {
  if (!tracks) return stream
  const codec = VIDEO[tracks.video?.codec ?? '']
  const first = tracks.audio[0]?.codec
  const audio =
    first && tracks.audio.every((track) => track.codec === first)
      ? AUDIO[first]
      : undefined
  const deep = tracks.video?.deep
  return {
    ...stream,
    ...(deep !== undefined && { deep }),
    ...((codec === 'HEVC' || codec === 'H.264' || codec === 'AV1') && {
      codec,
    }),
    ...((audio === 'TrueHD' ||
      audio === 'DTS' ||
      audio === 'E-AC-3' ||
      audio === 'AC-3' ||
      audio === 'Opus' ||
      audio === 'AAC') && { audioCodec: audio }),
  }
}

/** Every browser that opens a container by itself decodes these. */
const PLAIN_AUDIO = ['AAC', 'Opus']

const decodesAudio = (codec: string | undefined, { audio }: Capabilities) =>
  codec !== undefined &&
  (PLAIN_AUDIO.includes(codec) || audio?.includes(codec) === true)

/** Unlike the ranking, where a browser that says nothing decodes anything:
 * here what it did not say is not known to play. */
const decodesVideo = (codec: string | undefined, { video }: Capabilities) =>
  codec !== undefined && video?.includes(codec) === true

const containerOf = (filename?: string) => {
  const extension = /\.(\w+)$/.exec(filename ?? '')?.[1]?.toLowerCase()
  return extension === 'm4v' ? 'mp4' : extension
}

const saysTenBits = ({ release, filename }: StatedRelease) =>
  /\b(?:10[ .-]?bits?|hi10p?)\b/i.test(`${release ?? ''} ${filename ?? ''}`)

/** Whether the picture is known to need more than a decoder of 8 bits: by its
 * tracks, else by what the listing says plainly. HDR and Dolby Vision always do,
 * but a name that puts them beside H.264 is wrong in one of the two. */
const isDeep = (file: StatedRelease) =>
  file.deep ??
  ((file.codec !== 'H.264' && Boolean(file.hdr?.length)) || saysTenBits(file))

/** Whether the device is known to have no decoder for the picture (#5014). Only
 * one that says what it decodes in 10 bits is known to lack any. */
export function lacksDecoder(
  file: StatedRelease,
  { tenBits }: Pick<Capabilities, 'tenBits'> = {},
) {
  if (!tenBits || !isDeep(file)) return false
  if (file.hdr?.includes('DV') && tenBits.includes('DV')) return false
  return file.codec ? !tenBits.includes(file.codec) : !tenBits.length
}

/** Whether the tracks of a file, once read, may show that the device has no
 * decoder for it: it lacks one for 10 bits in some codec. */
export const mayLackDecoder = ({
  tenBits,
}: Pick<Capabilities, 'tenBits'> = {}) =>
  tenBits !== undefined &&
  ['H.264', 'HEVC', 'AV1'].some((codec) => !tenBits.includes(codec))

/** Whether the colours come out right: a file that names Dolby Vision needs a
 * decoder for it, and no browser decodes H.264 in 10 bits. */
const showsColours = (
  stated: StatedRelease,
  codec: string | undefined,
  { video }: Capabilities,
) =>
  (!stated.hdr?.includes('DV') || video?.includes('DV') === true) &&
  !(codec === 'H.264' && saysTenBits(stated))

/** Whether the page reads the debrid's links with the Extension: those of
 * Real-Debrid alone, the one that converts too. */
export const readsLinks = (
  { extension }: Capabilities,
  { converts }: RankedKey['debrid'],
) => extension === true && converts

/** Whether the request comes from a page whose best file is a self-sufficient
 * one: the website, without the Motor, which reads any track, and without the
 * Extension unless one of the `keys` gives links that it does not read.
 * The page has to say it opens files itself and has no Extension: an older one
 * says neither, and keeps the answers it had. Once she stopped waiting for a
 * language (`avoidAudio`), no language is left to prove. */
export const wantsSelfSufficient = ({
  browser,
  motor,
  remux,
  avoidAudio,
  capabilities,
  keys = [],
}: {
  browser?: boolean
  motor?: boolean
  remux?: boolean
  avoidAudio?: string
  capabilities?: Capabilities
  keys?: readonly Pick<RankedKey, 'debrid'>[]
}) =>
  browser === true &&
  !motor &&
  !remux &&
  !avoidAudio &&
  capabilities?.extension !== undefined &&
  (!capabilities.extension ||
    keys.some(({ debrid }) => !readsLinks(capabilities, debrid))) &&
  Boolean(capabilities.nativeContainers?.length)

/** Whether what the listing states leaves room for the file to be one: false
 * when it names a container or a codec this browser does not play. */
export function maySuffice(stated: StatedRelease, capabilities: Capabilities) {
  const { codec, audioCodec, filename } = stated
  const container = containerOf(filename)
  return (
    (!container ||
      capabilities.nativeContainers?.includes(container) === true) &&
    (!codec || decodesVideo(codec, capabilities)) &&
    (!audioCodec || decodesAudio(audioCodec, capabilities)) &&
    showsColours(stated, codec, capabilities)
  )
}

const regionOf = (tag: string) =>
  /^[a-z]+(?:-[a-z]{4})?-([a-z]{2}|\d{3})\b/i.exec(tag)?.[1]?.toUpperCase()

/** Whether audio stated as `stated` is what `wanted` asks for. European
 * Portuguese is not Brazilian; Portuguese alone may be either. */
export function sameLanguage(stated: string, wanted: string) {
  const regions = [regionOf(stated), regionOf(wanted)]
  return (
    languageBase(stated) !== '' &&
    languageBase(stated) === languageBase(wanted) &&
    (languageBase(wanted) !== 'pt' ||
      regions.includes(undefined) ||
      regions[0] === regions[1])
  )
}

/** Whether the first track is proven to be the dialogue in a language wanted.
 * A browser may start by the track the file marks instead of the first, so a
 * mark on another one leaves it unproven. */
export function heardFirst(
  [first, ...others]: FileTracks['audio'],
  language: string | readonly string[],
) {
  if (!first?.language) return false
  if (first.role === 'commentary' || first.role === 'description') return false
  if (first.default === false && others.some((track) => track.default))
    return false
  const { language: stated } = first
  return [language].flat().some((wanted) => sameLanguage(stated, wanted))
}

// Cast cannot switch tracks in the original file. A Matroska header also
// rules out an MP4 regardless of what the listing calls it.
export function castTracksPlay({ source, audio, video }: FileTracks) {
  const first = audio[0]
  return (
    source !== 'header' &&
    (!video?.codec || video.codec === 'h264') &&
    !video?.deep &&
    (video?.height ?? 0) <= CAST_HEIGHT &&
    (video?.width ?? 0) <= 1920 &&
    !!first &&
    (!first.codec || first.codec === 'aac') &&
    (first.channels ?? 2) === 2 &&
    first.role !== 'commentary' &&
    first.role !== 'description' &&
    !audio.slice(1).some((track) => track.default)
  )
}

/** By the label or by the width, never by the height: a cropped 720p picture
 * is less than 720 lines tall. */
const isHighDefinition = (
  { resolution = 0 }: StatedRelease,
  video: NonNullable<FileTracks['video']>,
) => resolution >= 720 || (video.width ?? 0) >= 1280

/** The container of the file. Only a Matroska header is read
 * (`matroska-tracks.ts`). */
const containerIn = (
  source: FileTracks['source'],
  { filename }: StatedRelease,
) => containerOf(filename) ?? (source === 'header' ? 'mkv' : undefined)

/** Whether a browser that does what `capabilities` says opens the container and
 * decodes the first audio track and the picture. What is unknown does not
 * count. */
function opensAlone(
  { source, audio, video }: FileTracks,
  stated: StatedRelease,
  capabilities: Capabilities,
) {
  const container = containerIn(source, stated)
  const codec = VIDEO[video?.codec ?? '']
  return (
    container !== undefined &&
    capabilities.nativeContainers?.includes(container) === true &&
    decodesAudio(AUDIO[audio[0]?.codec ?? ''], capabilities) &&
    decodesVideo(codec, capabilities) &&
    showsColours(stated, codec, capabilities)
  )
}

/** Whether a page beside the Motor plays the MKV as it is, with nothing
 * converted (#6014): its browser opens it, and what it hears first is the only
 * track or proven to be in one of `languages`. */
export function playsBesideMotor(
  tracks: FileTracks,
  stated: StatedRelease,
  {
    motor,
    remux,
    capabilities,
    languages,
  }: {
    motor?: boolean
    remux?: boolean
    capabilities?: Capabilities
    languages?: readonly string[]
  },
) {
  if (!motor || !remux || !capabilities?.opensMkv || !languages) return false
  const { audio, video } = tracks
  // A title of two originals: the Motor plays the one listed first, when it is
  // in the file.
  const best = languages.find((wanted) =>
    audio.some(({ language }) => language && sameLanguage(language, wanted)),
  )
  // Matroska defaults to true when FlagDefault is absent. A browser can
  // choose any marked track. A provider's unknown flag cannot rule one out.
  const safeDefaults = audio
    .slice(1)
    .every(
      (track) =>
        track.default === false ||
        (heardFirst([track], best ?? []) &&
          decodesAudio(AUDIO[track.codec ?? ''], capabilities)),
    )
  return (
    safeDefaults &&
    (audio.length === 1 || heardFirst(audio, best ?? [])) &&
    !(video?.codec === 'h264' && video.deep) &&
    opensAlone(tracks, stated, { ...capabilities, nativeContainers: ['mkv'] })
  )
}

/** Whether the file plays by itself, in `language`, in a browser that does
 * what `capabilities` says: it opens the container, hears `language` in the
 * first audio track, decodes that track and the picture, and the picture is
 * 720p or better. What is unknown does not count. */
export function selfSufficient(
  tracks: FileTracks,
  {
    language,
    stated,
    capabilities,
  }: {
    language: string | readonly string[]
    stated: StatedRelease
    capabilities: Capabilities
  },
) {
  const { audio, video } = tracks
  if (!video || (capabilities.cast && !castTracksPlay(tracks))) return false
  return (
    opensAlone(tracks, stated, capabilities) &&
    heardFirst(audio, language) &&
    isHighDefinition(stated, video)
  )
}
