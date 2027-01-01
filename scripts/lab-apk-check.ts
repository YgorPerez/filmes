// Whether an APK is the lab app (#5892), before it goes to a device's queue:
//
//   node scripts/lab-apk-check.ts <apk>
//
// With ANDROID_HOME, Build Tools 36.0.0 and Java. It exits with 0 for the lab
// app, 1 for another APK, whose `reasons` say why, and 2 when it could not read
// it, which is no pass either.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const LAB_PACKAGE = 'cloud.temestudo.finder.lab'
const PACKAGE = LAB_PACKAGE
/** The same in every lab build (`packages/finder/lab/lab.gradle`): Android
 * refuses a lower one over a higher one in an app that cannot be debugged. */
const VERSION_CODE = '1'
/** The certificate of `packages/finder/lab/lab.keystore`. */
const SIGNER =
  'e13b033881c2d533a468a9679b06f3bb4bc65c8f7b78fb2e78266f5915c60427'
const PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
]

/** What the Android tools say of an APK. */
export type LabEvidence = {
  /** `aapt dump badging` */
  badging: string
  /** `apksigner verify --print-certs` */
  signers: string
  /** `aapt dump xmltree … AndroidManifest.xml` */
  manifest: string
}

export type LabApkInspection =
  | {
      readonly status: 'pass'
      readonly sha256: string
      readonly reasons: readonly string[]
    }
  | {
      readonly status: 'fail'
      readonly sha256: string
      readonly reasons: readonly string[]
    }
  | { readonly status: 'unverified'; readonly reason: string }

/** Why the APK is not the lab app; nothing when it is. */
export function checkLabApk({ badging, signers, manifest }: LabEvidence) {
  const [, name = 'unknown', code = 'unknown'] =
    /^package: name='([^']+)' versionCode='(\d+)'/m.exec(badging) ?? []
  const certificates = [
    ...signers.matchAll(/certificate SHA-256 digest: ([a-f0-9]+)$/gm),
  ].map(([, digest]) => digest)
  const updatesOff =
    /"expo\.modules\.updates\.ENABLED"[^\n]*\n\s*A: android:value\([^)]*\)=\(type 0x12\)0x0$/m
  return [
    name !== PACKAGE && `package ${name}, not ${PACKAGE}`,
    code !== VERSION_CODE && `version code ${code}, not ${VERSION_CODE}`,
    /^application-debuggable$/m.test(badging) && 'debuggable',
    (certificates.length !== 1 || certificates[0] !== SIGNER) &&
      'not signed with the lab key alone',
    ...PERMISSIONS.map(
      (permission) =>
        !badging.includes(`uses-permission: name='${permission}'`) &&
        `no permission ${permission}`,
    ),
    !updatesOff.test(manifest) && 'takes updates',
  ].filter((reason) => reason !== false)
}

function read(file: string): LabEvidence {
  const sdk = process.env.ANDROID_HOME
  if (!sdk) throw new Error('missing ANDROID_HOME')
  const tools = join(sdk, 'build-tools', '36.0.0')
  // Windows ends its lines in CRLF.
  const run = (command: string, args: string[]) =>
    execFileSync(command, args, {
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    }).replaceAll('\r\n', '\n')
  const aapt = (...args: string[]) =>
    run(join(tools, 'aapt'), ['dump', ...args])
  return {
    badging: aapt('badging', file),
    // The jar: Node does not start the `.bat` that Windows has in its place.
    signers: run('java', [
      '-jar',
      join(tools, 'lib', 'apksigner.jar'),
      'verify',
      '--print-certs',
      file,
    ]),
    manifest: aapt('xmltree', file, 'AndroidManifest.xml'),
  }
}

/** Inspect an APK file on disk against the lab app contract. */
export function inspectLabApk(filePath: string): LabApkInspection {
  try {
    const file = resolve(filePath)
    const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
    const reasons = checkLabApk(read(file))
    return reasons.length
      ? { status: 'fail', sha256, reasons }
      : { status: 'pass', sha256, reasons }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'inspection failed'
    return { status: 'unverified', reason }
  }
}

if (import.meta.main) {
  const result = inspectLabApk(process.argv[2] ?? '')
  console.log(JSON.stringify(result))
  process.exitCode =
    result.status === 'pass' ? 0 : result.status === 'fail' ? 1 : 2
}
