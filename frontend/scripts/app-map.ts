// The source map of the app's JavaScript (#2935), read from what Metro wrote. `app-update.yml` closes the one of an
// update in the job that exports it, which has no secret; whoever built an APK sends its own from that machine:
//
//   node frontend/scripts/app-map.ts close <export> <public key>   (`map-box.ts`)
//   node frontend/scripts/app-map.ts apk   (VPS_* as for vps.ts, and FILMES_SOURCE_MAPS_KEY)
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import version from '../../packages/finder/app-version.json' with { type: 'json' }
import { appBundle, sealMap } from '../server/source-maps.ts'
import { bundleOf } from './app-update.ts'
import { apkMapPlan, type VpsPaths } from './deploy-plan.ts'
import { closeMap } from './map-box.ts'
import { builtAppMap } from './source-maps.ts'
import { keyFile } from './ssh-key.ts'
import {
  followThePlan,
  overSsh,
  publication,
  targetFrom,
  type Vps,
} from './vps.ts'

/** Closes the map of the export in `dir`, in its place. */
export function closeExportMap(dir: string, publicKey: string) {
  const map = join(dir, `${bundleOf(dir)}.map`)
  writeFileSync(map, closeMap(builtAppMap(map), publicKey))
}

/** Where Gradle leaves the map of a release's JS. */
const APK_MAP = resolve(
  import.meta.dirname,
  '../../packages/finder/android/app/build/generated/sourcemaps/react/release/index.android.bundle.map',
)

/** Sends the map of the JS inside the APK of version `code`. */
export function publishApkMap({
  map = APK_MAP,
  code = version.code,
  secret,
  vps,
  say,
  paths,
}: {
  map?: string
  code?: number
  secret: string
  vps: Vps
  say: (line: string) => void
  paths?: VpsPaths
}) {
  const scratch = mkdtempSync(join(tmpdir(), 'app-map-'))
  try {
    const name = appBundle(String(code))
    const file = join(scratch, name)
    writeFileSync(file, sealMap(name, builtAppMap(map), secret))
    followThePlan({ steps: apkMapPlan({ name, file, paths }), vps, say })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [mode, dir, publicKey] = process.argv.slice(2)
  const say = (line: string) => console.log(`[app-map] ${line}`)
  const stop = (message: string) => {
    console.error(`[app-map] ${message}`)
    process.exit(1)
  }
  if (mode === 'close' && dir && publicKey) closeExportMap(dir, publicKey)
  else if (mode === 'apk') {
    const secret = process.env.FILMES_SOURCE_MAPS_KEY
    const target = targetFrom(process.env)
    if (!secret)
      stop('FILMES_SOURCE_MAPS_KEY is missing: the one in the GitHub secret.')
    else if (typeof target === 'string') stop(target)
    else {
      const vps = overSsh({ ...target, key: keyFile(target.key) }, { say })
      publication(() => publishApkMap({ secret, vps, say }))
    }
  } else
    stop('Usage: node scripts/app-map.ts close <export> <public key> | apk')
}
