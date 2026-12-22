// The Finder app's updates over the air, from CI to the VPS (#2757, map
// #2752). `.github/workflows/app-update.yml` runs, in packages/finder:
//
//   expo export --platform android --output-dir <dir>
//   node frontend/scripts/app-update.ts prepare <dir> <runtime version>
//   node frontend/scripts/app-update.ts publish <dir>   (VPS_* as for vps.ts)
//
// `prepare` writes `<dir>/update.json`: the manifest the site serves
// (`frontend/src/platform/app-updates.ts`) without its URLs, with an id
// taken from the files, so the same JS is the same update. `publish` sends
// it only when the VPS serves another one.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appUpdatePlan, updatesFolder, type VpsPaths } from './deploy-plan.ts'
import { keyFile } from './ssh-key.ts'
import { followThePlan, overSsh, targetFrom, type Vps } from './vps.ts'

/** The types of the assets Metro exports, by extension. */
const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  json: 'application/json',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
}

type Metadata = {
  fileMetadata: {
    android: { bundle: string; assets: { path: string; ext: string }[] }
  }
}

function asset(dir: string, path: string, contentType: string, ext: string) {
  const bytes = readFileSync(join(dir, path))
  return {
    path,
    hash: createHash('sha256').update(bytes).digest('base64url'),
    key: createHash('md5').update(bytes).digest('hex'),
    contentType,
    fileExtension: ext,
  }
}

/** An id in the shape of a UUID, from what the app would download. */
function idOf(hashes: readonly string[]) {
  const hex = createHash('sha256').update(hashes.join('\n')).digest('hex')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${((Number.parseInt(hex[16] ?? '0', 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}

type Update = ReturnType<typeof prepareUpdate>

/** Writes `<dir>/update.json` for the export in `dir`. */
export function prepareUpdate(dir: string, runtime: string, now = new Date()) {
  const { bundle, assets } = (
    JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8')) as Metadata
  ).fileMetadata.android
  const launchAsset = asset(dir, bundle, 'application/javascript', '.bundle')
  const files = assets.map(({ path, ext }) =>
    asset(
      dir,
      path,
      TYPES[ext.toLowerCase()] ?? 'application/octet-stream',
      `.${ext}`,
    ),
  )
  const update = {
    id: idOf([runtime, launchAsset.hash, ...files.map((f) => f.hash)]),
    createdAt: now.toISOString(),
    runtimeVersion: runtime,
    launchAsset,
    assets: files,
  }
  writeFileSync(join(dir, 'update.json'), `${JSON.stringify(update)}\n`)
  return update
}

/** Sends the update prepared in `dir` and makes it the one served, unless
 * it already is. */
export function publishUpdate({
  dir,
  vps,
  say,
  paths,
}: {
  dir: string
  vps: Vps
  say: (line: string) => void
  paths?: VpsPaths
}) {
  const { id, runtimeVersion: runtime } = JSON.parse(
    readFileSync(join(dir, 'update.json'), 'utf8'),
  ) as Update
  const current = vps
    .run(`cat "${updatesFolder(runtime, paths)}/current" 2>/dev/null || true`)
    .trim()
  if (current === id) {
    say(`Update ${id} is already live for runtime ${runtime}.`)
    return
  }
  const scratch = mkdtempSync(join(tmpdir(), 'app-update-'))
  try {
    const tar = join(scratch, `${id}.tar`)
    const packed = spawnSync('tar', ['-cf', tar, '-C', dir, '.'])
    if (packed.status !== 0) throw new Error('tar could not pack the update.')
    followThePlan({
      steps: appUpdatePlan({ runtime, id, tar, paths }),
      vps,
      say,
    })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [mode, dir, runtime] = process.argv.slice(2)
  const stop = (message: string) => {
    console.error(`[app-update] ${message}`)
    process.exit(1)
  }
  const say = (line: string) => console.log(`[app-update] ${line}`)
  if (mode === 'prepare' && dir && runtime) {
    const { id } = prepareUpdate(dir, runtime)
    say(`Update ${id} for runtime ${runtime}.`)
  } else if (mode === 'publish' && dir) {
    const target = targetFrom(process.env)
    if (typeof target === 'string') stop(target)
    else
      publishUpdate({
        dir,
        vps: overSsh({ ...target, key: keyFile(target.key) }, { say }),
        say,
      })
  } else
    stop(
      'Usage: node scripts/app-update.ts prepare <export> <runtime version> | publish <export>',
    )
}
