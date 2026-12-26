import { expect, test } from 'vite-plus/test'
import type { FileTracks } from './file-tracks'
import {
  maySuffice,
  selfSufficient,
  wantsSelfSufficient,
  type StatedRelease,
} from './self-sufficient'
import { capabilitiesOf, type Capabilities } from './sources'

const track = (
  language: string | null,
  more: Partial<FileTracks['audio'][number]> = {},
): FileTracks['audio'][number] => ({
  language,
  codec: 'aac',
  channels: 2,
  role: 'main',
  default: true,
  ...more,
})
const file = (
  audio: FileTracks['audio'],
  more: Partial<FileTracks> = {},
): FileTracks => ({
  source: 'header',
  video: { codec: 'h264', width: 1920, height: 1080 },
  audio,
  ...more,
})
/** Brave on Android. */
const brave: Capabilities = {
  nativeContainers: ['mkv', 'mp4', 'webm'],
  extension: false,
  video: ['H.264', 'AV1'],
  audio: [],
}
const suffices = (
  tracks: FileTracks,
  {
    language = 'de',
    stated = { filename: 'film.mkv' },
    capabilities = brave,
  }: {
    language?: string | string[]
    stated?: StatedRelease
    capabilities?: Capabilities
  } = {},
) => selfSufficient(tracks, { language, stated, capabilities })

test('the wanted language has to be proven on the first track', () => {
  const [german, english] = [track('de'), track('en')]
  expect(suffices(file([german, english]))).toBe(true)
  expect(suffices(file([english, german]))).toBe(false)
  expect(suffices(file([track(null)]))).toBe(false)
  expect(suffices(file([]))).toBe(false)
  // A title with several original languages.
  expect(suffices(file([english]), { language: ['de', 'en'] })).toBe(true)
  // Nobody knows the original language.
  expect(suffices(file([english]), { language: 'original' })).toBe(false)
})

test('Portuguese from Portugal is not the Brazilian audio asked for', () => {
  const brazilian = { language: 'pt-BR' }
  expect(suffices(file([track('pt-PT')]), brazilian)).toBe(false)
  expect(suffices(file([track('pt-BR')]), brazilian)).toBe(true)
  expect(suffices(file([track('pt')]), brazilian)).toBe(true)
  expect(suffices(file([track('en-US')]), { language: 'en' })).toBe(true)
  expect(suffices(file([track('es-419')]), { language: 'es-ES' })).toBe(true)
})

test('a commentary, an audio description or a track the file does not start with is no proof', () => {
  expect(suffices(file([track('de', { role: 'commentary' })]))).toBe(false)
  expect(suffices(file([track('de', { role: 'description' })]))).toBe(false)
  const quiet = track('de', { default: false })
  expect(suffices(file([quiet, track('en')]))).toBe(false)
  expect(suffices(file([quiet, track('en', { default: false })]))).toBe(true)
})

test("Real-Debrid's list, which says neither role nor mark, is proof", () => {
  const listed = track('de', { role: null, default: null })
  const tracks = file([listed], { source: 'provider' })
  expect(suffices(tracks)).toBe(true)
  // Without a name nothing says which container it is.
  expect(suffices(tracks, { stated: { resolution: 1080 } })).toBe(false)
  expect(suffices(file([track('de')]), { stated: {} })).toBe(true)
})

test('the browser has to decode the first track and the picture', () => {
  const dolby = file([track('de', { codec: 'eac3' })])
  expect(suffices(dolby)).toBe(false)
  const desktop = { ...brave, audio: ['E-AC-3'], video: ['H.264', 'HEVC'] }
  expect(suffices(dolby, { capabilities: desktop })).toBe(true)
  const video = { codec: 'hevc', width: 1920, height: 1080 }
  const hevc = file([track('de')], { video })
  expect(suffices(hevc)).toBe(false)
  expect(suffices(hevc, { capabilities: desktop })).toBe(true)
  const dolbyVision = { filename: 'film.mkv', hdr: ['DV'] }
  expect(suffices(hevc, { capabilities: desktop, stated: dolbyVision })).toBe(
    false,
  )
  expect(suffices(file([track('de', { codec: null })]))).toBe(false)
  expect(suffices(file([track('de')], { video: null }))).toBe(false)
  const tenBits = { filename: 'film.mkv', release: 'Film 1080p Hi10P x264' }
  expect(suffices(file([track('de')]), { stated: tenBits })).toBe(false)
})

test('720p is told by the label or the width, never by the height', () => {
  const sized = (width: number, height: number) =>
    file([track('de')], { video: { codec: 'h264', width, height } })
  expect(suffices(sized(1280, 536))).toBe(true)
  expect(suffices(sized(960, 720))).toBe(false)
  const labelled = { filename: 'film.mkv', resolution: 720 }
  expect(suffices(sized(960, 720), { stated: labelled })).toBe(true)
})

test('the browser has to open the container', () => {
  const safari = { ...brave, nativeContainers: ['mp4'] }
  const german = file([track('de')])
  expect(suffices(german, { capabilities: safari })).toBe(false)
  const m4v = { filename: 'film.m4v' }
  expect(suffices(german, { capabilities: safari, stated: m4v })).toBe(true)
})

test('a name rules a file out only by what it states', () => {
  expect(maySuffice({}, brave)).toBe(true)
  expect(maySuffice({ codec: 'H.264', audioCodec: 'AAC' }, brave)).toBe(true)
  expect(maySuffice({ audioCodec: 'E-AC-3' }, brave)).toBe(false)
  expect(maySuffice({ codec: 'HEVC' }, brave)).toBe(false)
  expect(maySuffice({ filename: 'film.avi' }, brave)).toBe(false)
})

test('a page that does not say what the rule needs, or that has the Motor or the Extension, is left alone', () => {
  const says = (sent: object, more: object = {}) =>
    wantsSelfSufficient({
      browser: true,
      capabilities: capabilitiesOf(sent),
      ...more,
    })
  const page = { nativeContainers: ['mkv'], extension: false }
  expect(says(page)).toBe(true)
  expect(says({ video: ['H.264'], audio: [] })).toBe(false)
  expect(says({ nativeContainers: ['mkv'] })).toBe(false)
  expect(says({ ...page, extension: true })).toBe(false)
  const key = (converts: boolean) => ({
    debrid: { converts, onlyCached: false, cachedFirst: false },
  })
  const [read, unread] = [key(true), key(false)]
  const extension = { ...page, extension: true }
  expect(says(extension, { keys: [read] })).toBe(false)
  // It reads the links of the debrid that converts alone.
  expect(says(extension, { keys: [read, unread] })).toBe(true)
  expect(says(extension, { keys: [unread], motor: true })).toBe(false)
  expect(says({ extension: false })).toBe(false)
  expect(says(page, { motor: true })).toBe(false)
  expect(says(page, { remux: true })).toBe(false)
  expect(says(page, { browser: false })).toBe(false)
  // Nothing said of a codec is nothing known.
  const silent = capabilitiesOf(page)!
  expect(suffices(file([track('de')]), { capabilities: silent })).toBe(false)
})
