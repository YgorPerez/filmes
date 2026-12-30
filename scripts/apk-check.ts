import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'

// Reviewed Finder 1148 support libraries plus standalone FFmpeg components.
// A new native dependency needs identification before it can count as support.
const support = new Set([
  'libappmodules.so',
  'libass.so',
  'libasskt.so',
  'libc++_shared.so',
  'libengine-jni.so',
  'libexpo-modules-core.so',
  'libexpo-modules-jsi.so',
  'libexpo-modules-v2.so',
  'libexpo-modules-worklets.so',
  'libexpo-updates.so',
  'libfbjni.so',
  'libffmpegJNI.so',
  'libgesturehandler.so',
  'libhermestooling.so',
  'libhermesvm.so',
  'libimage_processing_util_jni.so',
  'libimagepipeline.so',
  'libjsi.so',
  'libnative-filters.so',
  'libnative-imagetranscoder.so',
  'libreact_codegen_rngesturehandler_codegen.so',
  'libreact_codegen_rnscreens.so',
  'libreact_codegen_safeareacontext.so',
  'libreactnative.so',
  'libreanimated.so',
  'librivulet-engine.so',
  'librnscreens.so',
  'libsurface_util_jni.so',
  'libworklets.so',
  'libzstd-kmp.so',
  'libavcodec.so',
  'libavformat.so',
  'libavfilter.so',
  'libavutil.so',
  'libswresample.so',
  'libswscale.so',
  'libavdevice.so',
])

// These exact dev.jdtech.mpv:libmpv:1.1.0 JNI objects have DT_NEEDED
// libmpv.so (readelf -d on each AAR entry). Recheck before pinning a new build.
const reviewedBridges = new Map([
  [
    'lib/arm64-v8a/libplayer.so',
    '2b8b2704b47c44d8cced6c7c5ebdac8888aa0a49668429610f54b785fca3885f',
  ],
  [
    'lib/armeabi-v7a/libplayer.so',
    'b00360cc3eb89b3de6d140b216d2954f47d7cd9a6c3e487867922df16474c70a',
  ],
])

export function checkApk(
  family: string,
  target: string,
  entries: string[],
  descriptors: string[],
  evidence: { manifest?: string; bridges?: ReadonlyMap<string, string> } = {},
) {
  const libraries = entries.filter((entry) =>
    /^lib\/[^/]+\/[^/]+\.so$/.test(entry),
  )
  const abis = [
    ...new Set(libraries.map((entry) => entry.split('/')[1])),
  ].sort()
  const exo = descriptors.some((line) =>
    /'L(androidx\/media3\/exoplayer|com\/google\/android\/exoplayer2)\/ExoPlayerImpl;'/.test(
      line,
    ),
  )
  const mpv = abis.filter((abi) => libraries.includes(`lib/${abi}/libmpv.so`))
  const report = { family, target, abis, libraries, exo, mpv }
  const unverified = (reason: string) => ({
    ...report,
    status: 'unverified',
    reason,
  })
  if (
    !['phone', 'android-tv', 'fire-tv'].includes(family) ||
    !['exoplayer', 'libmpv'].includes(target)
  )
    return unverified('unknown family or target')
  const manifest = evidence.manifest ?? ''
  const standaloneMedia3 =
    entries.includes('classes.dex') &&
    !entries.some((name) => name.endsWith('.so') || name.startsWith('lib/')) &&
    descriptors.some((line) =>
      line.includes("'Landroidx/media3/exoplayer/ExoPlayerImpl;'"),
    ) &&
    /E: manifest\b/.test(manifest) &&
    /E: application\b/.test(manifest) &&
    !/\bsplit\b|isSplitRequired|requiredSplitTypes|splitTypes|configForSplit|isFeatureSplit|com\.android\.vending\.splits/i.test(
      manifest,
    )
  if (!descriptors.length || (!abis.length && !standaloneMedia3))
    return unverified('incomplete DEX or native inventory')
  if (
    abis.some(
      (abi) => !['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'].includes(abi),
    )
  )
    return unverified('unknown ABI')
  const unknown = libraries.find((entry) => {
    const name = entry.split('/')[2]
    if (name === 'libplayer.so') {
      return (
        !reviewedBridges.has(entry) ||
        evidence.bridges?.get(entry) !== reviewedBridges.get(entry) ||
        !mpv.includes(entry.split('/')[1]) ||
        !descriptors.some((line) => line.includes("'Ldev/jdtech/mpv/MPVLib;'"))
      )
    }
    return name !== 'libmpv.so' && !support.has(name)
  })
  if (unknown) return unverified('unknown native dependency')
  if (
    !exo &&
    descriptors.some((line) =>
      /\/(media3\/exoplayer|android\/exoplayer2)\//.test(line),
    )
  )
    return unverified('partial ExoPlayer dependency')
  const fail = (reason: string) => ({ ...report, status: 'fail', reason })
  if (exo && mpv.length) return fail('multiple playback engines')
  const missing = abis.find((abi) => !mpv.includes(abi))
  if (!exo && missing) return fail(`missing playback engine for ${missing}`)
  const engine = exo ? 'exoplayer' : 'libmpv'
  if (engine !== target) return fail(`expected ${target}, found ${engine}`)
  return { ...report, status: 'pass' }
}

async function inspect(file: string, family: string, target: string) {
  const sdk = process.env.ANDROID_HOME
  if (!sdk) return { status: 'unverified', reason: 'missing ANDROID_HOME' }
  const tools = join(sdk, 'build-tools', '36.0.0')
  const aapt = (action: string, kind?: string) =>
    execFileSync(
      join(tools, 'aapt'),
      [
        action,
        ...(kind ? [kind] : []),
        file,
        ...(kind === 'xmltree' ? ['AndroidManifest.xml'] : []),
      ],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      },
    )
  const entries = aapt('list').split(/\r?\n/)
  const identity = /^package: name='([^']+)' versionCode='(\d+)'/.exec(
    aapt('dump', 'badging'),
  )
  if (!identity || !/^cloud\.temestudo\.finder(\.|$)/.test(identity[1]))
    return { status: 'unverified', reason: 'unknown package' }

  const bridges = new Map<string, string>()
  for (const entry of reviewedBridges.keys()) {
    if (!entries.includes(entry)) continue
    const bytes = execFileSync('unzip', ['-p', file, entry], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 65536,
    })
    bridges.set(entry, createHash('sha256').update(bytes).digest('hex'))
  }

  // Inspect definitions across all DEX files. References and strings are not dependencies.
  const dump = spawn(join(tools, 'dexdump'), [file], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  })
  const descriptors: string[] = []
  let opened = 0
  const lines = createInterface({ input: dump.stdout })
  lines.on('line', (line) => {
    if (line.startsWith("Opened '")) opened++
    if (line.startsWith('  Class descriptor')) descriptors.push(line)
  })
  const [code] = await once(dump, 'close')
  if (
    code !== 0 ||
    opened !== entries.filter((name) => name.endsWith('.dex')).length
  )
    return { status: 'unverified', reason: 'incomplete DEX scan', code }
  return {
    package: identity[1],
    versionCode: identity[2],
    dexFiles: opened,
    ...checkApk(family, target, entries, descriptors, {
      bridges,
      manifest: aapt('dump', 'xmltree'),
    }),
  }
}

if (import.meta.main) {
  const [family, target, path] = process.argv.slice(2)
  try {
    const file = resolve(path)
    const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
    const result = await inspect(file, family, target)
    console.log(JSON.stringify({ family, target, sha256, ...result }))
    process.exitCode =
      result.status === 'pass' ? 0 : result.status === 'fail' ? 1 : 2
  } catch (error) {
    const code =
      error instanceof Error && 'code' in error
        ? error.code
        : error instanceof Error && 'status' in error
          ? error.status
          : 'invalid input'
    console.log(
      JSON.stringify({
        status: 'unverified',
        reason: 'inspection failed',
        code,
      }),
    )
    process.exitCode = 2
  }
}
