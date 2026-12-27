// The job that publishes the weekly update (#4080) against the fake VPS
// (`fake-vps.ts`), with a fake site, a fake `git` and a fake GitHub: what goes
// live, what comes back, and what lands on `master`.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import type { Vps } from './vps.ts'
import { aVps, SHA_1, SHA_2 } from './vps-test-kit.ts'
import type { Tool } from './weekly-run.ts'
import { publishWeekly } from './weekly-publish.ts'

/** The VPS tests run the plan in a bash, which Windows lacks. */
const NO_BASH = process.platform === 'win32'

const VERSION = 'weekly-77'
const SCHEMA = 5
const manifestOf = (date: string) =>
  `${JSON.stringify({ dumps: { 'title.basics.tsv.gz': { date } } }, null, 2)}\n`
const OLD = manifestOf('2026-12-10')
const NEW = manifestOf('2026-12-28')
const blob = (text: string) =>
  createHash('sha1').update(`blob ${text.length}\0${text}`).digest('hex')

const BODIES: Record<string, string> = {
  '/': 'tt0133093',
  '/filme/tt0111161': 'tt0111161',
  '/serie/tt0903747': 'tt0903747',
  '/nome/Q25191': 'Christopher Nolan',
  '/explorar?q=matrix': 'tt0133093',
}

type Asked = {
  /** The answer of a page, by the database that is live. */
  page?: (
    path: string,
    live: string,
  ) => Response | 'slow' | 'refused' | undefined
  masterSchema?: number
  masterManifest?: string
  /** The exits of the PUTs that commit the manifest, in order. */
  puts?: readonly ('ok' | 'lost' | 409 | 500)[]
  /** Before the job, on a VPS where all is ready. */
  prepare?: (vps: ReturnType<typeof aVps>) => void
  through?: (vps: Vps) => Vps
  env?: Record<string, string>
}

/** A VPS whose live database is `v2`, after `v1`, with the run's sent. */
function aReadyVps() {
  const vps = aVps()
  const db = join(vps.paths.data, 'db')
  mkdirSync(db, { recursive: true })
  for (const version of ['v1', 'v2', VERSION])
    writeFileSync(join(db, `${version}.sqlite`), `SQLite format 3\0${version}`)
  writeFileSync(join(vps.paths.folder, 'db-live'), 'v2\n')
  writeFileSync(join(vps.paths.folder, 'db-previous'), 'v1\n')
  vps.publish(SHA_1)
  vps.calls()
  return vps
}

/** What the workflow gives the job. */
const ENV = {
  VPS_HOST: 'vps.example',
  VPS_SSH_KEY: '/keys/vps-key',
  GH_TOKEN: 'gh-token',
  GITHUB_REPOSITORY: 'o/r',
  GITHUB_REF: 'refs/heads/master',
  GITHUB_RUN_ID: '77',
  WEEKLY_PLAN: JSON.stringify({
    replaces: 'v2',
    schema: SCHEMA,
    manifest: NEW,
  }),
}

const OK = { status: 0, stdout: '', stderr: '' }

/** GitHub's `master`, by git and by gh: the commits that landed on it, each
 * with the database `live` said then. */
function aMaster(asked: Asked, live: () => string) {
  const commits: Record<string, string>[] = []
  let master = asked.masterManifest ?? OLD
  const puts = [...(asked.puts ?? [])]

  const git = (line: string) => {
    if (line.includes('schema-version.ts'))
      return `export const SCHEMA_VERSION = ${asked.masterSchema ?? SCHEMA}\n`
    if (line.includes('rev-parse HEAD:')) return `${blob(OLD)}\n`
    if (line.includes('rev-parse FETCH_HEAD:')) return `${blob(master)}\n`
    return ''
  }
  const put = (args: readonly string[]) => {
    const outcome = puts.shift() ?? 'ok'
    if (typeof outcome === 'number')
      return { ...OK, status: 1, stderr: `gh: words (HTTP ${outcome})` }
    const fields = Object.fromEntries(
      args
        .filter((_, at) => args[at - 1] === '-f')
        .map((field) => [
          field.slice(0, field.indexOf('=')),
          field.slice(field.indexOf('=') + 1),
        ]),
    )
    expect(fields.sha).toBe(blob(master))
    master = Buffer.from(fields.content!, 'base64').toString()
    // What the site had when the manifest landed.
    commits.push({ ...fields, live: live() })
    return outcome === 'lost' ? { ...OK, status: 1, stderr: 'EOF' } : OK
  }
  const run: Tool = (command, args, { env }) => {
    const line = [command, ...args].join(' ')
    expect(line).not.toContain('gh-token')
    if (command === 'git') return { ...OK, stdout: git(line) }
    expect(command).toBe('gh')
    expect(env.GH_TOKEN).toBe('gh-token')
    expect(env.VPS_SSH_KEY).toBeUndefined()
    return args.includes('PUT')
      ? put(args)
      : { ...OK, stdout: `${blob(master)}\n` }
  }
  return { commits, run }
}

/** The site from outside: the pages of the database `live` says, in `visits`. */
function aSite(asked: Asked, live: () => string) {
  const visits: string[] = []
  const fetch = async (url: string) => {
    const path = url.replace('https://finder.temestudo.cloud', '')
    const version = live()
    visits.push(`${version} ${path}`)
    const answer = asked.page?.(path, version)
    if (answer === 'slow')
      throw new DOMException('The operation timed out.', 'TimeoutError')
    if (answer === 'refused')
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('at vps.example'), {
          code: 'ECONNREFUSED',
        }),
      })
    return answer ?? new Response(BODIES[path])
  }
  return { visits, fetch }
}

async function publishing(asked: Asked = {}, vps = aReadyVps()) {
  asked.prepare?.(vps)
  const pointer = (name: string) =>
    vps.read(join(vps.paths.folder, name))?.trim() ?? ''
  const { commits, run } = aMaster(asked, () => pointer('db-live'))
  const { visits, fetch } = aSite(asked, () => pointer('db-live'))
  const said: string[] = []
  let waited = 0
  let summary = ''
  let reasons: readonly string[] = []
  const passed = await publishWeekly({
    env: { ...ENV, ...asked.env },
    repo: '/repo',
    connect: () => asked.through?.(vps.vps) ?? vps.vps,
    run,
    fetch,
    async wait(ms) {
      waited += ms
    },
    say: (line) => said.push(line),
    summarize: (text) => {
      summary = text
    },
    stopped: (found) => {
      reasons = found
    },
    paths: vps.paths,
  })
  const log = said.join('\n')
  // The issue says only what the public log said.
  for (const reason of reasons) expect(log).toContain(reason)
  expect(reasons.length > 0).toBe(!passed)
  expect(`${log}${summary}`).not.toMatch(
    /vps\.example|gh-token|vps-key|the log of/,
  )
  return {
    passed,
    log,
    summary,
    reasons,
    visits,
    commits,
    waited,
    live: pointer('db-live'),
    previous: pointer('db-previous'),
    databases: readdirSync(join(vps.paths.data, 'db')).sort(),
    opens: vps.variables('filmes-app').find((v) => v.startsWith('FILMES_DATA')),
    vps,
  }
}

describe.skipIf(NO_BASH)('the publication of the weekly update', () => {
  it('swaps the database, opens real pages, and then puts the manifest alone on master', async () => {
    const run = await publishing()

    expect(run.log).not.toContain('Stopped')
    expect(run.passed).toBe(true)
    expect(run.live).toBe(VERSION)
    expect(run.opens).toBe(`FILMES_DATABASE=/data/db/${VERSION}.sqlite`)
    expect(run.previous).toBe('v2')
    expect(run.databases).toEqual(['v2.sqlite', `${VERSION}.sqlite`])
    expect(run.visits).toEqual(
      ['v2', VERSION].flatMap((live) =>
        Object.keys(BODIES).map((path) => `${live} ${path}`),
      ),
    )
    expect(run.commits).toEqual([
      {
        branch: 'master',
        sha: blob(OLD),
        message: `Weekly catalog: pin the dumps of 2026-12-28\n\nThe database ${VERSION} is live with them.`,
        content: Buffer.from(NEW).toString('base64'),
        live: VERSION,
      },
    ])
    expect(run.summary).toContain('It is published.')
  })

  it('leaves the site and master as they were when the new app does not answer', async () => {
    const run = await publishing({
      prepare: (vps) => vps.breakWith('app-does-not-answer'),
    })

    expect(run.passed).toBe(false)
    expect(run.summary).toContain(
      'Swap the database: The new app did not answer on /saude at port',
    )
    expect(run.summary).toContain('The site still has the database v2.')
    expect(run.live).toBe('v2')
    expect(run.previous).toBe('v1')
    expect(run.databases).toEqual(['v1.sqlite', 'v2.sqlite'])
    expect(run.commits).toEqual([])
  })
})

describe.skipIf(NO_BASH)('a page of the publication that is slow', () => {
  it('goes back when a real page is slow, and keeps the database before for a later rollback', async () => {
    const run = await publishing({
      page: (path, live) =>
        path === '/filme/tt0111161' && live === VERSION ? 'slow' : undefined,
    })

    expect(run.passed).toBe(false)
    expect(run.summary).toContain(
      'Open real pages: /filme/tt0111161 took more than 8 s.',
    )
    expect(run.reasons).toEqual([
      'Open real pages: /filme/tt0111161 took more than 8 s.',
      'The site went back to the database v2.',
    ])
    expect(run.summary).toContain('The site went back to the database v2.')
    expect(run.live).toBe('v2')
    expect(run.opens).toBe('FILMES_DATABASE=/data/db/v2.sqlite')
    expect(run.previous).toBe('v1')
    expect(run.databases).toEqual(['v1.sqlite', 'v2.sqlite'])
    expect(run.commits).toEqual([])
  })

  it('gives a page the time to warm up', async () => {
    let slow = 2
    const run = await publishing({
      page: (path, live) =>
        path === '/' && live === VERSION && slow-- > 0 ? 'slow' : undefined,
    })
    expect(run.passed).toBe(true)
    expect(run.live).toBe(VERSION)
    expect(run.waited).toBe(30_000)
  })
})

describe.skipIf(NO_BASH)('a swap with the site or the connection down', () => {
  it.each([
    ['slow', () => 'slow' as const, '/ took more than 8 s'],
    ['broken', () => new Response('', { status: 500 }), '/ answered 500'],
    [
      'refusing connections',
      () => 'refused' as const,
      '/ did not connect (Error ECONNREFUSED)',
    ],
    ['empty', () => new Response('<html>'), '/ came without what it shows'],
  ])('does not swap on a site that is %s already', async (_, page, reason) => {
    const run = await publishing({ page })
    expect(run.passed).toBe(false)
    expect(run.summary).toContain(
      `The site is not well, and nothing changed: ${reason}.`,
    )
    expect(run.live).toBe('v2')
    const calls = run.vps.calls()
    expect(calls.some((call) => call.startsWith('docker run'))).toBe(false)
  })

  it('goes on when the connection falls and the VPS ends the swap by itself', async () => {
    const run = await publishing({
      through: (vps) => ({
        ...vps,
        run(script) {
          const output = vps.run(script)
          if (script.includes('probe_new_container'))
            throw new Error('ssh failed (exited with 255).')
          return output
        },
      }),
    })
    expect(run.log).toContain('the swap ended well')
    expect(run.passed).toBe(true)
    expect(run.live).toBe(VERSION)
    expect(run.commits).toHaveLength(1)
  })
})

describe.skipIf(NO_BASH)('why something failed stays in the log', () => {
  const slowNow = (path: string, live: string) =>
    path === '/' && live === VERSION ? ('slow' as const) : undefined
  /** The VPS whose scripts `fails` says stop answering. */
  const without =
    (fails: (script: string, swaps: number) => boolean) => (vps: Vps) => {
      let swaps = 0
      return {
        ...vps,
        run(script: string) {
          if (script.includes('probe_new_container')) swaps += 1
          if (fails(script, swaps)) throw new Error('ssh timed out.')
          return vps.run(script)
        },
      }
    }

  it('of a swap, when the VPS then does not say what is live', async () => {
    const run = await publishing({
      through: without((_, swaps) => swaps > 0),
    })
    expect(run.log).toContain('The swap did not end well:')
    expect(run.summary).toContain('Nobody knows which database the site has')
  })

  it('of the page and of the way back, when the VPS then says nothing', async () => {
    const run = await publishing({
      page: slowNow,
      through: without((_, swaps) => swaps > 1),
    })
    expect(run.log).toContain('/ took more than 8 s: going back to')
    expect(run.log).toContain('Going back did not end well:')
    expect(run.reasons.at(-1)).toBe(
      '/ took more than 8 s, and nobody knows whether the site went back to the database v2: look at it now.',
    )
  })
})

describe.skipIf(NO_BASH)('what it finds changed since the build', () => {
  it.each<[string, Asked, string]>([
    [
      'a schema master changed: a database release is pending',
      { masterSchema: 6 },
      'A database release is pending',
    ],
    [
      'other dumps pinned on master',
      { masterManifest: manifestOf('2026-12-20') },
      'master pins other dumps',
    ],
    [
      'another live database',
      {
        prepare: (vps) =>
          writeFileSync(join(vps.paths.folder, 'db-live'), 'v1\n'),
      },
      'The live database is v1, and this one was checked against v2',
    ],
    [
      'a branch that is not master',
      { env: { GITHUB_REF: 'refs/heads/x' } },
      'Only a run from master publishes.',
    ],
    [
      'no plan from the build',
      { env: { WEEKLY_PLAN: '' } },
      'The build left no plan to publish.',
    ],
  ])('stops at %s', async (_, asked, reason) => {
    const run = await publishing(asked)
    expect(run.passed).toBe(false)
    expect(run.summary).toContain(reason)
    expect(run.summary).toContain('Nothing was published.')
    expect(run.live).not.toBe(VERSION)
    expect(run.commits).toEqual([])
  })
})

describe.skipIf(NO_BASH)('the manifest on master', () => {
  const noLanding = { puts: [500, 500, 500, 500, 500] } as const
  const slow = (_: string, live: string) =>
    live === VERSION ? ('slow' as const) : undefined

  it('lands on a later try without taking back a database whose pages opened once, however slow the site is', async () => {
    const vps = aReadyVps()
    await publishing(noLanding, vps)

    const again = await publishing({ page: slow }, vps)

    expect(again.passed).toBe(true)
    expect(again.live).toBe(VERSION)
    expect(again.databases).toEqual(['v2.sqlite', `${VERSION}.sqlite`])
    expect(again.commits).toHaveLength(1)
    expect(again.visits).toEqual([])
  })

  it('a try that died between the swap and the pages still opens them, and goes back', async () => {
    const vps = aReadyVps()
    await publishing(noLanding, vps)
    rmSync(join(vps.paths.folder, 'db-proven'))

    const again = await publishing({ page: slow }, vps)

    expect(again.passed).toBe(false)
    expect(again.live).toBe('v2')
    expect(again.commits).toEqual([])
  })

  it('lands past a push that got there first, and once when the answer is lost', async () => {
    const run = await publishing({ puts: [409, 'lost'] })
    expect(run.passed).toBe(true)
    expect(run.commits).toHaveLength(1)
  })

  it('that does not land leaves the site as it is, says it, and lands when the job runs again', async () => {
    const vps = aReadyVps()
    const run = await publishing({ puts: [500, 500, 500, 500, 500] }, vps)
    expect(run.passed).toBe(false)
    expect(run.summary).toContain(
      'Put the manifest on master: GitHub answered 500. The new database is live',
    )
    expect(run.log).toContain(JSON.stringify(JSON.parse(NEW)))
    expect(run.live).toBe(VERSION)

    vps.calls()
    const again = await publishing({}, vps)
    expect(again.passed).toBe(true)
    expect(again.commits).toHaveLength(1)
    expect(again.live).toBe(VERSION)
    expect(again.previous).toBe('v2')
    expect(vps.calls().some((call) => call.startsWith('docker run -d'))).toBe(
      false,
    )
  })
})

it.skipIf(NO_BASH)(
  'a code deploy after it takes the new database',
  async () => {
    const run = await publishing()
    run.vps.publish(SHA_2)
    expect(run.vps.read(join(run.vps.paths.folder, 'db-live'))).toBe(
      `${VERSION}\n`,
    )
    expect(
      existsSync(join(run.vps.paths.data, 'db', `${VERSION}.sqlite`)),
    ).toBe(true)
    expect(
      run.vps.variables('filmes-app').filter((v) => v.includes('DATABASE')),
    ).toEqual([`FILMES_DATABASE=/data/db/${VERSION}.sqlite`])
  },
)
