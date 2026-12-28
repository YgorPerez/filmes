// The weekly update's build (#4079) with a fake VPS, fake processes and no
// network: what it runs, what it refuses, what it tells the public log, and
// what it leaves for the job that publishes (#4080).
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vite-plus/test'
import { fakeVps } from './fake-vps.ts'
import type { Vps } from './vps.ts'
import {
  liveProbe,
  parseLiveProbe,
  peaksOf,
  runWeekly,
} from './weekly-catalog.ts'
import type { Tool } from './weekly-run.ts'
import { ROOT, useFixture } from '../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

/** The VPS tests run the scripts in a bash, which Windows lacks. */
const NO_BASH = process.platform === 'win32'

const SCHEMA = 76297224
const LIVE_SHA = 'a'.repeat(40)
const HEAD = 'b'.repeat(40)

/** The packages a script imports, itself or through the scripts beside it. */
function packagesOf(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return []
  seen.add(file)
  return [
    ...readFileSync(file, 'utf8').matchAll(/^(?:import|\}).* from '(.+)'$/gm),
  ].flatMap(([, name = '']) => {
    if (name.startsWith('.')) return packagesOf(join(dirname(file), name), seen)
    return name.startsWith('node:') ? [] : [name]
  })
}

/** Everything that may never be in a public log. */
const SECRETS = {
  VPS_HOST: 'vps.example',
  VPS_SSH_KEY: '/keys/vps-key',
  FILMES_DATA_REMOTE: 'git@example.org:someone/private-data.git',
  FILMES_DATA_DEPLOY_KEY: '/keys/data-key',
  FILMES_TMDB_CHAVE: 'tmdb-secret-value',
}

const gz = (text: string) => gzipSync(text)
const FILES = {
  'embeddings.jsonl.gz': gz(
    '{"model":"m"}\n{"tconst":"tt1","vector":"AA=="}\n{"tconst":"tt2","vector":"AA=="}\n',
  ),
  'wikidata-ids.json.gz': gz('old ids'),
}
const shaOf = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex')
const pinOf = (bytes: Buffer, date: string) => ({
  bytes: bytes.length,
  date,
  sha256: shaOf(bytes),
  source: 'a source',
})
const DUMPS = {
  'embeddings.jsonl.gz': pinOf(FILES['embeddings.jsonl.gz'], '2026-12-11'),
  'wikidata-ids.json.gz': pinOf(FILES['wikidata-ids.json.gz'], '2026-12-26'),
  'title.basics.tsv.gz': {
    ...pinOf(Buffer.from('imdb'), '2026-12-25'),
    source: 'IMDb',
  },
}

function buildFile(file: string, schema: number, films: readonly string[]) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA user_version = ${schema};
    CREATE TABLE filmes (id TEXT PRIMARY KEY, kind TEXT NOT NULL);
    CREATE TABLE episodios (id TEXT PRIMARY KEY);
    CREATE TABLE vetores_do_enredo (filme_id TEXT PRIMARY KEY) WITHOUT ROWID;
    INSERT INTO filmes VALUES ('tt9', 'show');
    INSERT INTO episodios VALUES ('tt10');`)
  for (const id of films) {
    db.prepare("INSERT INTO filmes VALUES (?, 'film')").run(id)
    if (id !== 'tt3') db.exec(`INSERT INTO vetores_do_enredo VALUES ('${id}')`)
  }
  db.close()
}

type Asked = {
  /** The live database's line, or what the VPS says instead. */
  probe?: string
  masterSchema?: number
  builtSchema?: number
  films?: string[]
  /** What the engine's `update` and `rebuild` print and exit with. */
  update?: { status?: number | null; stdout?: string; stderr?: string }
  rebuild?: { status?: number | null; stdout?: string; stderr?: string }
  /** What the engine prints of the catalog additions. */
  additions?: string
  /** The store was not seeded. */
  noStore?: boolean
  /** The error of the SSH. */
  sshFails?: string
  /** The command that fails. */
  fails?: string
  env?: Record<string, string>
  liveSha?: string
  /** The upload of the database loses its connection. */
  uploadFails?: boolean
}

/** What makes a run publish. */
const PUBLISH = {
  PUBLISH: 'true',
  GITHUB_REF: 'refs/heads/master',
  GITHUB_RUN_ID: '77',
}

/** This checkout, with the config the run reads. */
function aRepo(root: string) {
  const repo = join(root, 'repo')
  mkdirSync(join(repo, 'config'), { recursive: true })
  writeFileSync(
    join(repo, 'config/catalog-versions.json'),
    JSON.stringify({ dumps: DUMPS }),
  )
  writeFileSync(
    join(repo, 'config/catalog-checks.json'),
    '{"largestFall":0.01}',
  )
  return repo
}

/** What a script changes on the VPS, of what the tests look at. */
const changesOf = (script: string) => [
  ...(script.includes('/db/weekly-*') ? ['drop'] : []),
  ...(script.includes('manifests/weekly-77') && script.includes('.new')
    ? ['store manifest']
    : []),
]

/** The lines of a store that has every private file. */
const STORED = Object.values(FILES)
  .map((bytes) => `stored ${shaOf(bytes)}\n`)
  .join('')

/** A VPS that keeps the store and says in `onVps` what it was asked to change,
 * in order. */
function aLiveVps(asked: Asked, onVps: string[]): Vps {
  return {
    run(script) {
      if (asked.sshFails) throw new Error(asked.sshFails)
      onVps.push(...changesOf(script))
      if (script.includes('echo "incoming $BIGGER"'))
        return `database weekly-77\nincoming 1\nfree ${1024 ** 4}\n${STORED}`
      if (script.includes('docker run'))
        return (
          asked.probe ?? `${asked.liveSha ?? LIVE_SHA} v9 ${SCHEMA} 3 1 1\n`
        )
      return asked.noStore ? '' : STORED
    },
    upload: () => expect.unreachable('nothing goes up'),
    send(_, to) {
      expect(asked.env?.['PUBLISH']).toBe('true')
      onVps.push(`send ${to}`)
      if (asked.uploadFails) throw new Error('rsync failed (exited with 12)')
    },
    receive(_, to) {
      const name = Object.keys(FILES).find((file) => to.includes(file))!
      writeFileSync(to, FILES[name as keyof typeof FILES])
    },
  }
}

const OK = { status: 0, stdout: '', stderr: '' }

/** What the engine's `update` leaves and answers: one source kept its copy. */
function updateIn(work: string, asked: Asked) {
  const versions = join(work, 'state/catalog-versions.json')
  const { dumps } = JSON.parse(readFileSync(versions, 'utf8')) as {
    dumps: typeof DUMPS
  }
  dumps['title.basics.tsv.gz'].date = '2027-01-01'
  writeFileSync(versions, JSON.stringify({ dumps }))
  const kept = [
    {
      source: 'wikidata-ids',
      date: '2026-12-26',
      reason: 'QLever: HTTP 429',
    },
  ]
  const warnings = ['a warning with words of the network']
  return {
    ...OK,
    stdout: JSON.stringify({ kept, warnings }),
    ...asked.update,
  }
}

/** What the engine's `rebuild` leaves and answers. */
function rebuildIn(work: string, asked: Asked) {
  const { builtSchema = SCHEMA, films = ['tt1', 'tt2', 'tt3'] } = asked
  buildFile(join(work, 'out/filmes.sqlite'), builtSchema, films)
  return { ...OK, stdout: '{"database":"x","tables":{}}', ...asked.rebuild }
}

/** What Docker answers, by the script of the engine it runs. */
function theEngine(line: string, work: string, asked: Asked) {
  if (line.includes('catalog-additions.ts'))
    return { ...OK, stdout: asked.additions ?? '{"added":["tt3"]}\n' }
  if (line.includes('catalog-update.ts')) return updateIn(work, asked)
  if (line.includes('db-rebuild.ts')) return rebuildIn(work, asked)
  return OK
}

type Call = { line: string; env: Record<string, string | undefined> }

/** Git and Docker, which keep in `calls` what they were asked. */
function theTools(work: string, asked: Asked, calls: Call[]): Tool {
  return (command, args, { env }) => {
    const line = [command, ...args].join(' ')
    calls.push({ line, env })
    if (asked.fails && line.includes(asked.fails))
      return {
        status: 128,
        stdout: '',
        stderr: `fatal: ${SECRETS.FILMES_DATA_REMOTE} people/someone.md`,
      }
    if (line.includes('rev-parse')) return { ...OK, stdout: `${HEAD}\n` }
    if (line.includes(' show '))
      return {
        ...OK,
        stdout: `export const SCHEMA_VERSION = ${asked.masterSchema ?? SCHEMA}\n`,
      }
    return theEngine(line, work, asked)
  }
}

/** Runs the dry run over a machine where all goes well but for `asked`. */
function dryRun(asked: Asked = {}) {
  const root = tempFolder('weekly-catalog')
  const work = join(root, 'work')
  const said: string[] = []
  const calls: Call[] = []
  const reasons: string[] = []
  const onVps: string[] = []
  const vps = aLiveVps(asked, onVps)

  let summary = ''
  const plans: object[] = []
  const passed = runWeekly({
    env: { ...SECRETS, GITHUB_TOKEN: 'github-token', ...asked.env },
    repo: aRepo(root),
    folder: work,
    connect: () => vps,
    run: theTools(work, asked, calls),
    say: (line) => said.push(line),
    summarize: (text) => {
      summary = text
    },
    handOver: (plan) => plans.push(plan),
    stopped: (problems) => reasons.push(...problems),
    peaks: () => ({ memory: 4 * 1024 ** 3, disk: 9 * 1024 ** 3 }),
  })
  const log = said.join('\n')
  // The issue says only what the public log said.
  for (const reason of reasons) expect(log).toContain(`Stopped. ${reason}`)
  expect(reasons.length > 0).toBe(!passed)
  const all = `${log}\n${summary}`
  return { passed, log, summary, calls, all, onVps, plans }
}

describe('the dry run', () => {
  it('updates the dumps, builds at the live commit and reports, and publishes nothing', () => {
    const { passed, summary, calls } = dryRun()

    expect(summary).toContain('passed every check')
    expect(passed).toBe(true)
    expect(summary).toContain(LIVE_SHA)
    expect(summary).toContain('| films | 3 | 3 | +0 |')
    expect(summary).toContain('| episodes | 1 | 1 | +0 |')
    expect(summary).toContain(
      '| title.basics.tsv.gz | 2026-12-25 | 2027-01-01 |',
    )
    expect(summary).toContain(
      '| wikidata-ids | 2026-12-26 | QLever: HTTP 429 |',
    )
    expect(summary).toContain('| Peak memory of the machine | 4.0 GB |')
    expect(summary).toContain('| Peak disk of the run | 9.0 GB |')
    expect(summary).toMatch(/\| Build the database \| [\d.]+ s \|/)

    const built = calls.find(({ line }) => line.includes('db-rebuild.ts'))!
    const worktree = calls.find(
      ({ line }) => line.includes('worktree') && line.includes(LIVE_SHA),
    )!
    const tree = worktree.line.split(' ').at(-2)!
    expect(built.line).toContain(`${tree}:/repo:ro`)
  })

  it('changes nothing on the VPS, leaves no plan, and says the numbers in the log too', () => {
    const { log, onVps, plans } = dryRun()
    expect(onVps).toEqual([])
    expect(plans).toEqual([])
    expect(log).toContain('Check, films: 3, and 3 live; 1% may go.')
    expect(log).toContain('Check, catalog additions: 1 of 1.')
    expect(log).toContain(
      'wikidata-ids kept its copy of 2026-12-26: QLever: HTTP 429.',
    )
  })

  it('installs one tree when the live commit is the one it runs from', () => {
    const installs = (liveSha: string) =>
      dryRun({ liveSha }).calls.filter(({ line }) => line.includes('install'))
    expect(installs(LIVE_SHA)).toHaveLength(2)
    expect(installs(HEAD)).toHaveLength(1)
  })

  it('links every package the scripts in the containers import', () => {
    const lines = dryRun().calls.map(({ line }) => line)
    const install = lines.find((line) => line.includes('pnpm install'))
    const linked = install?.split(/\s/)
    const scripts = lines.flatMap(
      (line) => / node (frontend\/scripts\/[\w-]+\.ts)/.exec(line)?.[1] ?? [],
    )
    expect(scripts).toHaveLength(3)
    for (const script of scripts)
      for (const name of packagesOf(join(ROOT, script)))
        expect(linked, `${script} imports ${name}`).toContain(
          `node_modules/${name}`,
        )
  })
})

describe('what the dry run keeps to itself', () => {
  it('keeps every secret, warning and private name out of the log and the summary', () => {
    const { all } = dryRun()
    for (const secret of [
      ...Object.values(SECRETS),
      'a warning',
      'tt3',
      'github-token',
    ])
      expect(all).not.toContain(secret)
  })

  it('gives the engine the TMDB key only to update, never with the private data nor both with a network, and nothing else', () => {
    const { calls } = dryRun()
    const boxes = calls.filter(({ line }) => line.startsWith('docker run'))
    expect(boxes).toHaveLength(5)
    for (const { line, env } of boxes) {
      const updates = line.includes('catalog-update.ts')
      const reads = /db-rebuild\.ts|catalog-additions\.ts/.test(line)
      expect(line).toContain('--cap-drop ALL')
      expect(line).not.toContain('docker.sock')
      for (const secret of Object.values(SECRETS))
        expect(line).not.toContain(secret)
      expect(Object.keys(env).filter((name) => name in SECRETS)).toEqual(
        updates ? ['FILMES_TMDB_CHAVE'] : [],
      )
      expect(line.includes('-e FILMES_TMDB_CHAVE')).toBe(updates)
      expect(line.includes(':/data:ro')).toBe(reads)
      expect(line.includes('--network none')).toBe(reads)
    }
  })
})

describe('a run that publishes', () => {
  it('sends the private files, then the database, and leaves the plan', () => {
    const { passed, summary, onVps, plans } = dryRun({ env: PUBLISH })

    expect(summary).toContain('the next job publishes it')
    expect(passed).toBe(true)
    expect(onVps).toEqual([
      'drop',
      'store manifest',
      'send /opt/filmes/data/db/weekly-77.sqlite.part',
    ])
    expect(plans).toEqual([
      { replaces: 'v9', schema: SCHEMA, manifest: expect.any(String) },
    ])
    const [{ manifest }] = plans as [{ manifest: string }]
    expect(manifest).toContain('2027-01-01')
  })

  it('sends nothing that a check refused', () => {
    const { passed, onVps, plans } = dryRun({
      env: PUBLISH,
      films: ['tt1', 'tt2'],
    })
    expect(passed).toBe(false)
    expect(onVps).toEqual([])
    expect(plans).toEqual([])
  })

  it('takes away a database that did not go up whole, and leaves no plan', () => {
    const { passed, summary, onVps, plans } = dryRun({
      env: PUBLISH,
      uploadFails: true,
    })
    expect(passed).toBe(false)
    expect(summary).toContain('Send the database: rsync failed')
    expect(onVps.at(-1)).toBe('drop')
    expect(plans).toEqual([])
  })

  it('stops before anything on a branch that is not master', () => {
    const { passed, summary, calls } = dryRun({
      env: { ...PUBLISH, GITHUB_REF: 'refs/heads/spec/1-x' },
    })
    expect(passed).toBe(false)
    expect(summary).toContain('Only a run from master publishes')
    expect(calls).toEqual([])
  })
})

it('counts as the disk of the run only what it added', () => {
  expect(peaksOf('500 1000\n900 4000\n700 3000\n', 1000)).toEqual({
    memory: 900,
    disk: 3000,
  })
})

/** What a stopped run says; it never passes. */
function stopped(asked: Asked) {
  const { passed, summary, log, calls, all } = dryRun(asked)
  expect(passed).toBe(false)
  for (const secret of [...Object.values(SECRETS), 'someone.md'])
    expect(all).not.toContain(secret)
  expect(summary).toContain('stopped')
  return { summary, log, calls }
}

describe('what stops it', () => {
  it('a schema master changed since the live image: a database release is pending', () => {
    const { summary, calls } = stopped({ masterSchema: 5 })
    expect(summary).toContain('A database release is pending')
    expect(calls.some(({ line }) => line.startsWith('docker'))).toBe(false)
  })

  it('a built database of another schema', () => {
    const { summary } = stopped({ builtSchema: 5 })
    expect(summary).toContain('a database release is pending')
  })

  it('a failed check, with the counts', () => {
    const { summary } = stopped({ films: ['tt1', 'tt2'] })
    expect(summary).toContain('The films fell from 3 to 2')
    expect(summary).toContain('1 of the 1 catalog additions')
    expect(summary).toContain('| films | 3 | 2 | -1 |')
  })

  it('an engine error, by its code and never by its words', () => {
    const { summary } = stopped({
      rebuild: {
        status: 1,
        stdout:
          '{"error":{"code":"invalid_data","message":"people/someone.md: nota"}}',
      },
    })
    expect(summary).toContain('Build the database: invalid_data')
  })

  it('an engine that dies without an answer, by what kind of death', () => {
    const update = { status: 137, stdout: '', stderr: 'people/someone.md' }
    expect(stopped({ update }).summary).toContain(
      'Update the dumps: exit 137, killed, perhaps for lack of memory',
    )
    const rebuild = {
      status: 1,
      stdout: 'people/someone.md',
      stderr: "Error [ERR_MODULE_NOT_FOUND]: Cannot find 'people/someone.md'",
    }
    expect(stopped({ rebuild }).summary).toContain(
      'Build the database: exit 1, ERR_MODULE_NOT_FOUND',
    )
    const full = {
      status: 1,
      stdout: '',
      stderr: "{ code: 'ENOSPC', path: 'people/someone.md' }",
    }
    expect(stopped({ rebuild: full }).summary).toContain(
      'Build the database: exit 1, ENOSPC',
    )
  })
})

describe('a command that stops it', () => {
  it.each([
    [
      'title.basics.tsv.gz: HTTP 503',
      'title.basics.tsv.gz did not come (HTTP 503)',
    ],
    [
      'wikidata-ids não foi baixado (QLever: UND_ERR_CONNECT_TIMEOUT; WDQS: HTTP 500), e o catálogo não tem a cópia anterior',
      'wikidata-ids did not come (QLever: UND_ERR_CONNECT_TIMEOUT; WDQS: HTTP 500), with no last copy that serves',
    ],
    [
      'title.basics.tsv.gz: connect to someone.md failed',
      'title.basics.tsv.gz did not come (another reason)',
    ],
    [
      'someone.md: timed out',
      'a source the manifest does not name did not come (timed out)',
    ],
    [
      'people/someone.md quebrou',
      'a source the manifest does not name did not come (another reason)',
    ],
  ])(
    'an update that failed with "%s", by its source and kind',
    (message, said) => {
      const update = {
        status: 1,
        stdout: JSON.stringify({ error: { code: 'update_failed', message } }),
      }
      expect(stopped({ update }).summary).toContain(`Update the dumps: ${said}`)
    },
  )

  it.each([
    '{"error":{"code":"invalid_data"}}',
    '{"added":["people/someone.md"]}',
  ])('catalog additions the engine does not give: %s', (additions) => {
    expect(stopped({ additions }).summary).toContain(
      'Read the catalog additions: the engine did not say which films they are',
    )
  })

  it.each([
    ['clone', 'Fetch filmes-dados: exit 128'],
    ['worktree', 'Check out the code: exit 128'],
    ['install', 'Install the engine: exit 128'],
    [' show ', "Look at master's schema: exit 128"],
  ])('a %s that fails, by its exit code', (fails, reason) => {
    expect(stopped({ fails }).summary).toContain(reason)
  })
})

describe('what stops it on the way in', () => {
  it('a store nobody seeded, saying what it lacks', () => {
    expect(stopped({ noStore: true }).summary).toContain(
      'Fetch the private store: The store does not have embeddings.jsonl.gz, wikidata-ids.json.gz',
    )
  })

  it('a VPS out of reach, with the reason of the SSH', () => {
    expect(stopped({ sshFails: 'ssh timed out.' }).summary).toContain(
      'Ask what is live: ssh timed out.',
    )
  })

  it('a VPS that answers something else, without quoting it', () => {
    const { summary } = stopped({ probe: 'people/someone.md' })
    expect(summary).toContain('The VPS did not say what is live.')
  })

  it.each([
    'VPS_HOST',
    'FILMES_TMDB_CHAVE',
    'FILMES_DATA_REMOTE',
    'FILMES_DATA_DEPLOY_KEY',
  ])('no %s, before it asks anyone anything', (name) => {
    const { summary, calls } = stopped({ env: { [name]: '' } })
    expect(summary).toContain(`${name} is missing`)
    expect(calls).toEqual([])
  })

  it.each([
    ['<b>@who</b>', 'another reason'],
    ['datasets.imdbws.com', 'another reason'],
    [
      'QLever: UND_ERR_SOCKET; WDQS: words of a server',
      'QLever: UND_ERR_SOCKET; WDQS: another reason',
    ],
    [
      'rótulos: QLever: timed out; WDQS: resposta vazia',
      'rótulos: QLever: timed out; WDQS: resposta vazia',
    ],
    [
      'resposta pequena demais (12 de 4000 bytes)',
      'resposta pequena demais (12 de 4000 bytes)',
    ],
  ])('a source kept for "%s" is said by its kind', (reason, said) => {
    const kept = [{ source: 'wikidata-ids', date: '2026-12-26', reason }]
    const { summary } = dryRun({ update: { stdout: JSON.stringify({ kept }) } })
    expect(summary).toContain(`| wikidata-ids | 2026-12-26 | ${said} |`)
  })
})

describe.skipIf(NO_BASH)('what is live on the VPS', () => {
  /** A fake VPS with the app live, and no database yet. */
  const aVps = () => {
    const vps = fakeVps()
    mkdirSync(join(vps.paths.data, 'db'), { recursive: true })
    vps.seedLiveImage()
    return vps
  }

  it('comes from the live image and database, only read', () => {
    const { database } = useFixture()
    const vps = aVps()
    writeFileSync(join(vps.paths.folder, 'db-live'), 'v1\n')
    const file = join(vps.paths.data, 'db', 'v1.sqlite')
    writeFileSync(file, readFileSync(database))

    const [sha, ...rest] = vps.vps.run(liveProbe(vps.paths)).trim().split(' ')

    expect(sha).toBe('fixture')
    expect(rest).toHaveLength(5)
    expect(parseLiveProbe([LIVE_SHA, ...rest].join(' '))).toMatchObject({
      sha: LIVE_SHA,
      database: 'v1',
      counts: { films: expect.any(Number) },
    })
  })

  it('fails with no live database', () => {
    const vps = aVps()
    expect(() => vps.vps.run(liveProbe(vps.paths))).toThrow(
      'No app or no database is live',
    )
  })
})

const { parse } = createRequire(join(ROOT, 'packages/engine/package.json'))(
  'yaml',
) as { parse: (text: string, options: object) => Workflow }
type Workflow = {
  on: Record<string, unknown>
  permissions?: object
  concurrency?: { group: string }
  jobs: Record<
    string,
    {
      if?: string
      needs?: string | string[]
      outputs?: Record<string, string>
      permissions?: object
      concurrency?: object
    }
  >
}

const folder = resolve(ROOT, '.github/workflows')
const read = (name: string) =>
  parse(readFileSync(join(folder, name), 'utf8'), { merge: true })
const own = read('weekly-catalog.yml')
const TRIES = ['publish', 'publish-2', 'publish-3']
const TURNS = ['turn', 'turn-2', 'turn-3']

describe('the workflow', () => {
  it('starts by hand or on a schedule, and no other workflow calls it', () => {
    expect(Object.keys(own.on).sort()).toEqual([
      'schedule',
      'workflow_dispatch',
    ])
  })

  it("publishes in the deploy's turn, without cancelling who waits for it, and builds out of it", () => {
    for (const name of TRIES)
      expect(own.jobs[name]!.concurrency).toEqual({
        group: read('deploy.yml').concurrency!.group,
        'cancel-in-progress': false,
        queue: 'max',
      })
    for (const name of ['build', ...TURNS])
      expect(own.jobs[name]!.concurrency).toBeUndefined()
    expect(own.concurrency!.group).toBe('weekly-catalog')
  })

  it('leaves a burst of pushes with one deploy waiting, the newest', () => {
    expect(read('deploy.yml').concurrency).toEqual({
      group: 'deploy',
      'cancel-in-progress': false,
    })
  })

  it('tries again, twice and no more, only when a deploy took its turn', () => {
    expect(own.jobs['turn']!.if).toBe("needs.build.outputs.plan != ''")
    expect(own.jobs['publish']!.needs).toEqual(['build', 'turn'])
    for (const [at, lost] of [
      [2, 'publish'],
      [3, 'publish-2'],
    ] as const) {
      expect(own.jobs[`turn-${at}`]).toMatchObject({
        needs: lost,
        if: `\${{ !cancelled() && needs.${lost}.result == 'cancelled' }}`,
      })
      expect(own.jobs[`publish-${at}`]).toMatchObject({
        needs: ['build', `turn-${at}`],
        if: `\${{ !cancelled() && needs.turn-${at}.result == 'success' }}`,
      })
    }
    expect(Object.keys(own.jobs).sort()).toEqual(
      ['build', 'issue', ...TRIES, ...TURNS].sort(),
    )
  })
})

describe('what the workflow may do', () => {
  it('lets only the publication write to the repository', () => {
    for (const name of TRIES)
      expect(own.jobs[name]!.permissions).toEqual({ contents: 'write' })
    for (const name of TURNS)
      expect(own.jobs[name]!.permissions).toEqual({
        contents: 'read',
        actions: 'read',
      })
    expect(own.jobs['build']!.permissions).toBeUndefined()
    expect(own.permissions).toEqual({ contents: 'read' })
  })

  it('never names the secret of the port, whose digits would vanish from every number', () => {
    const text = readFileSync(join(folder, 'weekly-catalog.yml'), 'utf8')
    expect(text).not.toContain('secrets.VPS_PORT')
  })

  it('opens the issue after all of them, whatever happened to them, and never on a dry run', () => {
    const issue = own.jobs['issue']!
    expect([issue.needs!].flat().sort()).toEqual(
      ['build', ...TRIES, ...TURNS].sort(),
    )
    expect(issue.if).toBe(
      "always() && (github.event_name == 'schedule' || !inputs.dry_run)",
    )
    expect(issue.permissions).toEqual({ contents: 'read', issues: 'write' })
    // The reasons it reads are outputs the two jobs have.
    for (const job of ['build', ...TRIES])
      expect(own.jobs[job]!.outputs?.stopped).toBe(
        `\${{ steps.${job.replace(/-\d$/, '')}.outputs.stopped }}`,
      )
  })

  it('keeps nothing in an artifact or a cache', () => {
    const text = JSON.stringify(own.jobs)
    expect(text).not.toMatch(/artifact|cache/)
  })
})
