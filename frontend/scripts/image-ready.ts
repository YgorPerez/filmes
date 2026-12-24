// Waits for the image this deploy's `image` job pushes, which `publish` starts
// beside, and prints its digest: `vps.ts` pulls that one and no other.
// `deploy.yml` calls it like this, from `frontend/`:
//
//   GH_TOKEN=… node scripts/image-ready.ts <sha>
//
// An image is this deploy's when its labels name the commit and the run. The
// tag alone does not say it: publishing the same commit again finds the image
// of the time before. It stops when `image` ends without pushing one.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { createHash } from 'node:crypto'
import { APP } from './deploy-plan.ts'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

type Wanted = {
  sha: string
  /** The workflow's run, which `image` writes in a label. */
  run: string
  /** `<owner>/<repository>`, whose run it is. */
  repository: string
  token?: string
  fetch?: Fetch
  say?: (line: string) => void
  wait?: (ms: number) => Promise<void>
  now?: () => number
}

const EVERY_MS = 2_000
/** The time of the `image` job, and some for its runner to come. */
const GIVE_UP_MS = 12 * 60_000
/** How long the registry may take to show what the job pushed. */
const AFTER_PUSH_MS = 60_000

const IMAGE_TYPES =
  'application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'

const [, REGISTRY, NAME] = /^([^/]+)\/(.+)$/.exec(APP.registry)!

async function read(get: Fetch, url: string, headers: HeadersInit) {
  const response = await get(url, {
    headers,
    signal: AbortSignal.timeout(15_000),
  })
  if (response.ok) return response
  await response.body?.cancel()
  throw new Error(`${new URL(url).host} answered ${response.status}`)
}

/** The digest of the tag's image when it is this run's, from the registry
 * without a credential, as the VPS pulls it. */
async function pushed(get: Fetch, { sha, run }: Wanted) {
  const pass = (await (
    await read(
      get,
      `https://${REGISTRY}/token?service=${REGISTRY}&scope=repository:${NAME}:pull`,
      {},
    )
  ).json()) as { token: string }
  const authorization = `Bearer ${pass.token}`
  const at = `https://${REGISTRY}/v2/${NAME}`
  const manifest = await get(`${at}/manifests/sha-${sha}`, {
    headers: { authorization, accept: IMAGE_TYPES },
    signal: AbortSignal.timeout(15_000),
  })
  const text = await manifest.text()
  if (manifest.status === 404) return undefined
  if (!manifest.ok) throw new Error(`${REGISTRY} answered ${manifest.status}`)
  const { config } = JSON.parse(text) as { config: { digest: string } }
  const described = (await (
    await read(get, `${at}/blobs/${config.digest}`, { authorization })
  ).json()) as { config?: { Labels?: Record<string, string> } }
  const labels = described.config?.Labels ?? {}
  if (
    labels['org.opencontainers.image.revision'] !== sha ||
    labels['filmes.run'] !== run
  )
    return undefined
  return `sha256:${createHash('sha256').update(text).digest('hex')}`
}

/** How this run's `image` job ended, or undefined while it has not. */
async function imageJob(get: Fetch, { repository, run, token }: Wanted) {
  const response = await read(
    get,
    `https://api.github.com/repos/${repository}/actions/runs/${run}/jobs?per_page=100`,
    token ? { authorization: `Bearer ${token}` } : {},
  )
  const { jobs } = (await response.json()) as {
    jobs: { name: string; conclusion: string | null }[]
  }
  return jobs.find(({ name }) => name === 'image')?.conclusion ?? undefined
}

/** The digest of the image, once it is in the registry. */
export async function imageReady(wanted: Wanted) {
  const {
    fetch: get = fetch,
    say = () => {},
    wait = (ms) => new Promise((ready) => setTimeout(ready, ms)),
    now = Date.now,
  } = wanted
  let deadline = now() + GIVE_UP_MS
  let ended: string | undefined
  const said = new Set<string>()
  // A question that failed is asked again: the reason goes to the log once.
  const ask = async <T>(question: Promise<T>) => {
    try {
      return await question
    } catch (error) {
      const reason = (error as Error).message
      if (!said.has(reason)) say(`${reason}; asking again.`)
      said.add(reason)
      return undefined
    }
  }
  for (let turn = 0; now() < deadline; turn++) {
    // Every fifth turn: the API has a limit of requests, the registry none.
    if (ended === undefined && turn % 5 === 0) {
      ended = await ask(imageJob(get, wanted))
      if (ended !== undefined) deadline = now() + AFTER_PUSH_MS
    }
    if (ended !== undefined && ended !== 'success')
      throw new Error(`The image job ended as ${ended}: nothing to publish.`)
    const digest = await ask(pushed(get, wanted))
    if (digest) return digest
    await wait(EVERY_MS)
  }
  throw new Error(
    `The registry has no image of ${wanted.sha} from this run: nothing to publish.`,
  )
}

if (import.meta.main) {
  const [sha] = process.argv.slice(2)
  const { GITHUB_RUN_ID: run, GITHUB_REPOSITORY: repository } = process.env
  if (!sha || !run || !repository) {
    console.error(
      'Usage: GITHUB_RUN_ID=… GITHUB_REPOSITORY=… [GH_TOKEN=…] node scripts/image-ready.ts <sha>',
    )
    process.exit(2)
  }
  try {
    console.log(
      await imageReady({
        sha,
        run,
        repository,
        token: process.env.GH_TOKEN || undefined,
        say: (line) => console.error(`[image] ${line}`),
      }),
    )
  } catch (error) {
    console.error(`[image] ${(error as Error).message}`)
    process.exit(1)
  }
}
