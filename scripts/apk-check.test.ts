import { expect, it } from 'vite-plus/test'
import { checkApk } from './apk-check.ts'

const exo = "  Class descriptor  : 'Landroidx/media3/exoplayer/ExoPlayerImpl;'"
const arm = 'lib/arm64-v8a/'
const codecs = [arm + 'libffmpegJNI.so', arm + 'libass.so']

it('accepts packaged ExoPlayer with supporting codecs and the torrent engine', () => {
  expect(
    checkApk(
      'phone',
      'exoplayer',
      [...codecs, arm + 'libengine-jni.so'],
      [exo],
    ),
  ).toMatchObject({ status: 'pass', abis: ['arm64-v8a'] })
})

const mpv = arm + 'libmpv.so'
const common = "  Class descriptor  : 'Landroidx/media3/common/Player;'"

it('accepts libmpv in a single ABI split with Media3 common and FFmpeg', () => {
  expect(
    checkApk('fire-tv', 'libmpv', [...codecs, mpv], [common]),
  ).toMatchObject({
    status: 'pass',
    abis: ['arm64-v8a'],
  })
})

it('rejects both engines even if only one ABI includes libmpv', () => {
  expect(
    checkApk(
      'android-tv',
      'exoplayer',
      [mpv, 'lib/armeabi-v7a/libass.so'],
      [exo],
    ),
  ).toMatchObject({ status: 'fail', reason: 'multiple playback engines' })
})

it('rejects a missing engine in each ABI, including codec-only packages', () => {
  for (const entries of [codecs, [...codecs, 'lib/armeabi-v7a/libmpv.so']]) {
    expect(checkApk('phone', 'libmpv', entries, [common])).toMatchObject({
      status: 'fail',
      reason: 'missing playback engine for arm64-v8a',
    })
  }
})

it('reports the actual engine when the requested target differs', () => {
  expect(checkApk('phone', 'libmpv', codecs, [exo])).toMatchObject({
    status: 'fail',
    reason: 'expected libmpv, found exoplayer',
  })
})

it('leaves unsupported targets, incomplete evidence and unfamiliar players unverified', () => {
  for (const report of [
    checkApk('unknown', 'exoplayer', codecs, [exo]),
    checkApk('phone', 'other', codecs, [exo]),
    checkApk('phone', 'exoplayer', [], [exo]),
    checkApk('phone', 'libmpv', [mpv], []),
    checkApk('phone', 'exoplayer', ['lib/unknown/libass.so'], [exo]),
    checkApk('phone', 'exoplayer', [...codecs, arm + 'libvlc.so'], [exo]),
    checkApk('phone', 'exoplayer', [...codecs, arm + 'libopaque.so'], [exo]),
  ]) {
    expect(report.status).toBe('unverified')
  }
})

it('never accepts a partial ExoPlayer dependency alongside mpv', () => {
  const api = "  Class descriptor  : 'Landroidx/media3/exoplayer/ExoPlayer;'"
  expect(checkApk('phone', 'libmpv', [mpv], [api]).status).toBe('unverified')
})

const standalone = 'E: manifest (line=2)\n    E: application (line=17)'
it('requires a standalone manifest and positive Media3 DEX evidence for Java-only playback', () => {
  const inspect = (manifest: string, classes = [exo]) =>
    checkApk('phone', 'exoplayer', ['classes.dex'], classes, { manifest })
  expect(inspect(standalone).status).toBe('pass')
  expect(inspect(standalone, [common]).status).toBe('unverified')
  for (const marker of [
    'A: split="config.en"',
    'A: android:isSplitRequired(0x1010591)=true',
    'A: android:requiredSplitTypes="base__abi"',
    'E: uses-split',
    'A: android:name="com.android.vending.splits.required"',
  ]) {
    expect(inspect(standalone + '\n    ' + marker).status).toBe('unverified')
  }
})

it('accepts only the reviewed JNI bridge with its matching libmpv and binding', () => {
  const bridge = arm + 'libplayer.so'
  const binding = "  Class descriptor  : 'Ldev/jdtech/mpv/MPVLib;'"
  const digest =
    '2b8b2704b47c44d8cced6c7c5ebdac8888aa0a49668429610f54b785fca3885f'
  const inspect = (sha: string, entries = [bridge, mpv], classes = [binding]) =>
    checkApk('fire-tv', 'libmpv', entries, classes, {
      bridges: new Map([[bridge, sha]]),
    })
  expect(inspect(digest).status).toBe('pass')
  expect(inspect('unknown').status).toBe('unverified')
  expect(inspect(digest, [bridge, 'lib/armeabi-v7a/libmpv.so']).status).toBe(
    'unverified',
  )
  expect(inspect(digest, [bridge, mpv], [common]).status).toBe('unverified')
  expect(inspect(digest, [bridge, mpv], [binding, exo]).status).toBe('fail')
})
