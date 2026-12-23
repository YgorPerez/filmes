// The Finder app's updates over the air, from CI to the VPS (#2757, map
// #2752). `.github/workflows/app-update.yml` runs `expo export` and closes the
// source map of the JS (`app-map.ts`) in a job with no secret, since the app's
// code may have merged with nobody reading it (#2923). Then, in a job that
// runs none of that code:
//
//   node frontend/scripts/app-update.ts prepare <dir> <runtime version>
//   node frontend/scripts/app-update.ts publish <dir>   (VPS_* as for vps.ts)
//
// With `FILMES_SOURCE_MAPS_KEY`, `prepare` seals the map for the server
// (#2935) and takes the one the export had out of it.
//
// `prepare` writes `<dir>/update.json`: the manifest the site serves
// (`frontend/src/platform/app-updates.ts`) without its URLs, with the hash of
// its JS and assets in `content`. `publish` sends it only when the update the
// VPS serves has other content. The id and the date are new at each `prepare`:
// the app takes only an update newer than the one it runs, and keeps the date
// of an id it already has, so JS that comes back in a revert is a new update
// (#2867). A first connection to the VPS that times out leaves the exit code
// 75, as in vps.ts (#2953).
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appBundle, sealMap } from '../server/source-maps.ts'
import { appUpdatePlan, updatesFolder, type VpsPaths } from './deploy-plan.ts'
import { openMap, plainFiles } from './map-box.ts'
import { keyFile } from './ssh-key.ts'
import {
  followThePlan,
  overSsh,
  publication,
  targetFrom,
  type Vps,
} from './vps.ts'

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

/** What the export holds, the same for the same source. The bundle counts by
 * its name, where Metro puts the md5 of the JS (`entry-<md5>.hbc`): Hermes
 * writes a random temporary path into the bytecode, so its bytes differ at
 * each export. */
function contentOf(bundle: string, assets: readonly string[]) {
  if (!/-[0-9a-f]{32}\.\w+$/.test(bundle))
    throw new Error(`The bundle ${bundle} has no hash of its JS in its name.`)
  return createHash('sha256')
    .update([bundle, ...assets].join('\n'))
    .digest('hex')
}

const exported = (dir: string) =>
  (JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8')) as Metadata)
    .fileMetadata.android

/** The JS of the export in `dir`, from its root. */
export const bundleOf = (dir: string) => exported(dir).bundle

type Update = ReturnType<typeof prepareUpdate>

/** Writes `<dir>/update.json` for the export in `dir`. */
export function prepareUpdate(
  dir: string,
  runtime: string,
  now = new Date(),
  secret = process.env.FILMES_SOURCE_MAPS_KEY,
) {
  // It goes whole to the VPS, and the site serves what it names.
  const files = new Set(plainFiles(dir))
  const { bundle, assets } = exported(dir)
  for (const path of [bundle, ...assets.map((asset) => asset.path)])
    if (!files.has(path)) throw new Error(`The export has no file ${path}.`)
  const launchAsset = asset(dir, bundle, 'application/javascript', '.bundle')
  const listed = assets.map(({ path, ext }) =>
    asset(
      dir,
      path,
      TYPES[ext.toLowerCase()] ?? 'application/octet-stream',
      `.${ext}`,
    ),
  )
  const update = {
    id: randomUUID(),
    content: contentOf(
      bundle,
      listed.map((f) => f.hash),
    ),
    createdAt: now.toISOString(),
    runtimeVersion: runtime,
    launchAsset,
    assets: listed,
  }
  const map = join(dir, `${bundle}.map`)
  if (secret && existsSync(map)) {
    const name = appBundle(update.id)
    writeFileSync(
      join(dir, name),
      sealMap(name, openMap(readFileSync(map), secret), secret),
    )
  }
  rmSync(map, { force: true })
  writeFileSync(join(dir, 'update.json'), `${JSON.stringify(update)}\n`)
  return update
}

/** The update the VPS serves in `folder`, if any. */
function served(vps: Vps, folder: string) {
  const json = vps.run(
    `cat "${folder}/$(cat "${folder}/current" 2>/dev/null)/update.json" 2>/dev/null || true`,
  )
  return json.trim() ? (JSON.parse(json) as Partial<Update>) : null
}

/** Sends the update prepared in `dir` and makes it the one served, unless
 * the one served has the same JS and assets. */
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
  const {
    id,
    content,
    runtimeVersion: runtime,
  } = JSON.parse(readFileSync(join(dir, 'update.json'), 'utf8')) as Update
  const live = served(vps, updatesFolder(runtime, paths))
  if (live?.content === content) {
    say(`Update ${live.id} is already live for runtime ${runtime}.`)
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
    else {
      const vps = overSsh({ ...target, key: keyFile(target.key) }, { say })
      publication(() => publishUpdate({ dir, vps, say }))
    }
  } else
    stop(
      'Usage: node scripts/app-update.ts prepare <export> <runtime version> | publish <export>',
    )
}
