import { createSign, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

// The Finder app's updates over the air (#2757, map #2752): the Expo Updates
// protocol v1, spoken by the site to the app's `expo-updates`. CI exports the
// app's JS (`frontend/scripts/app-update.ts prepare`) and `publish`
// leaves it in the folder `FILMES_UPDATES` names:
//
//   <runtime version>/<update id>/update.json   the manifest, without URLs
//   <runtime version>/<update id>/<files>       the bundle and the assets
//   <runtime version>/current                    the update id served
//   <runtime version>/rollback                   when there, the app goes back
//                                                to its embedded bundle
//
// Everything the app receives is signed with the key in `FILMES_UPDATES_KEY`
// (rsa-v1_5-sha256), whose certificate the app carries: without the key the
// site offers nothing, and the app refuses anything unsigned.

/** Where the updates are, the private key in PEM, and the site's address. */
export type UpdateSettings = {
  folder?: string
  key?: string
  origin: string
}

/** Where the files of an update are, under the site. */
const UPDATE_PATH = '/app/atualizacao/arquivos'

/** A runtime version (a fingerprint) or an update id: one path segment. */
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

type Asset = {
  path: string
  hash: string
  key: string
  contentType: string
  fileExtension: string
}

type Update = {
  id: string
  createdAt: string
  runtimeVersion: string
  launchAsset: Asset
  assets: Asset[]
  extra?: Record<string, unknown>
}

const PROTOCOL = { 'expo-protocol-version': '1', 'expo-sfv-version': '0' }

const nothing = () =>
  new Response(null, {
    status: 204,
    headers: { ...PROTOCOL, 'cache-control': 'private, max-age=0' },
  })

const text = async (path: string) => {
  try {
    return (await readFile(path, 'utf8')).trim()
  } catch {
    return null
  }
}

async function readUpdate(folder: string, runtime: string, id: string) {
  if (!SEGMENT.test(id)) return null
  const json = await text(join(folder, runtime, id, 'update.json'))
  return json === null ? null : (JSON.parse(json) as Update)
}

/** `expo-signature`: the structured-field dictionary the app checks. */
function signature(body: string, key: string) {
  const sig = createSign('RSA-SHA256').update(body).sign(key, 'base64')
  return `sig="${sig}", keyid="main"`
}

/** One signed JSON part, and the multipart/mixed answer around them. */
function multipart(parts: { name: string; json: unknown }[], key: string) {
  const boundary = `finder-${randomUUID()}`
  const body = parts
    .map(({ name, json }) => {
      const content = JSON.stringify(json)
      return [
        `--${boundary}`,
        'content-type: application/json; charset=utf-8',
        `content-disposition: form-data; name="${name}"`,
        `expo-signature: ${signature(content, key)}`,
        '',
        content,
      ].join('\r\n')
    })
    .join('\r\n')
  return new Response(`${body}\r\n--${boundary}--\r\n`, {
    headers: {
      ...PROTOCOL,
      'cache-control': 'private, max-age=0',
      'content-type': `multipart/mixed; boundary=${boundary}`,
    },
  })
}

/** The answer to the app's question "is there an update for me?". */
export async function serveAppUpdate(
  request: Request,
  { folder, key, origin }: UpdateSettings,
) {
  const runtime = request.headers.get('expo-runtime-version') ?? ''
  if (
    request.headers.get('expo-protocol-version') !== '1' ||
    request.headers.get('expo-platform') !== 'android' ||
    !SEGMENT.test(runtime)
  )
    return new Response('Bad request', { status: 400 })
  if (!folder || !key) return nothing()
  const current = request.headers.get('expo-current-update-id')
  const embedded = request.headers.get('expo-embedded-update-id')

  const rollback = await text(join(folder, runtime, 'rollback'))
  if (rollback !== null) {
    if (current === embedded) return nothing()
    const commitTime = new Date(rollback || Date.now()).toISOString()
    return multipart(
      [
        {
          name: 'directive',
          json: { type: 'rollBackToEmbedded', parameters: { commitTime } },
        },
      ],
      key,
    )
  }

  const id = await text(join(folder, runtime, 'current'))
  const update = id && (await readUpdate(folder, runtime, id))
  if (!update || update.id === current) return nothing()
  const base = `${origin}${UPDATE_PATH}/${runtime}/${update.id}`
  const served = ({ path, ...asset }: Asset) => ({
    ...asset,
    url: `${base}/${path}`,
  })
  const manifest = {
    id: update.id,
    createdAt: update.createdAt,
    runtimeVersion: update.runtimeVersion,
    launchAsset: served(update.launchAsset),
    assets: update.assets.map(served),
    metadata: {},
    extra: update.extra ?? {},
  }
  return multipart([{ name: 'manifest', json: manifest }], key)
}

/** A file of a published update, `<runtime>/<id>/<path>`: only the bundle
 * and the assets its `update.json` lists, never changing. */
export async function serveAppUpdateFile(
  path: string,
  { folder }: Pick<UpdateSettings, 'folder'>,
) {
  const [runtime = '', id = '', ...rest] = path.split('/')
  const file = rest.join('/')
  const notFound = () => new Response('Not found', { status: 404 })
  if (!folder || !SEGMENT.test(runtime)) return notFound()
  const update = await readUpdate(folder, runtime, id)
  const asset = update
    ? [update.launchAsset, ...update.assets].find((a) => a.path === file)
    : undefined
  if (!asset) return notFound()
  try {
    const body = await readFile(join(folder, runtime, id, asset.path))
    return new Response(body, {
      headers: {
        'content-type': asset.contentType,
        'cache-control': 'public, max-age=31536000, immutable',
      },
    })
  } catch {
    return notFound()
  }
}

/** The settings from the app's environment on the VPS (`deploy-plan.ts`):
 * `FILMES_UPDATES`, the folder, and `FILMES_UPDATES_KEY`, the key's file. */
export async function updateSettings(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): Promise<UpdateSettings> {
  const keyFile = env.FILMES_UPDATES_KEY
  return {
    folder: env.FILMES_UPDATES || undefined,
    key: (keyFile && (await text(keyFile))) || undefined,
    origin: env.APP_ORIGIN || new URL(request.url).origin,
  }
}
