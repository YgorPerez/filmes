// `catalog:store` against the fake VPS (`fake-vps.ts`): the scripts run in a
// real bash, and a transfer copies the file where rsync would put it.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import { runCommand } from './catalog-store.ts'
import { fakeVps } from './fake-vps.ts'
import type { Vps } from './vps.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

/** The VPS tests run the scripts in a bash, which Windows lacks. */
const NO_BASH = process.platform === 'win32'

const ENV = { VPS_HOST: 'vps.example', VPS_SSH_KEY: '/keys/deploy' }
const GB = 1024 ** 3

const shaOf = (content: string) =>
  createHash('sha256').update(content).digest('hex')

/** The dumps only we have, and one anybody downloads. */
const DUMPS = {
  'embeddings.jsonl.gz': 'vectors',
  'tmdb-extras.jsonl.gz': 'extras',
  'wikidata-ids.json.gz': 'ids',
  'wikipedia-competicoes.json.gz': 'competitions',
  'title.basics.tsv.gz': 'imdb',
}
const PRIVATE = Object.keys(DUMPS).filter((name) => !name.startsWith('title'))

type Local = Parameters<typeof runCommand>[0]['local']

/** A machine with nothing in its catalog yet. */
function aMachine(): Local {
  const root = tempFolder('catalog-store')
  return {
    catalog: join(root, 'catalog'),
    versions: join(root, 'catalog-versions.json'),
    cache: join(root, 'cache', 'filmes-cache.sqlite'),
  }
}

/** Pins `dumps` in the machine's manifest, and puts them in its catalog. */
function pin(
  local: Local,
  dumps: Record<string, string>,
  { files = true } = {},
) {
  const pins: Record<string, { sha256: string; bytes: number }> = {}
  for (const [name, content] of Object.entries(dumps)) {
    const sha256 = shaOf(content)
    pins[name] = { sha256, bytes: content.length }
    if (!files) continue
    mkdirSync(join(local.catalog, sha256), { recursive: true })
    writeFileSync(join(local.catalog, sha256, name), content)
  }
  writeFileSync(local.versions, JSON.stringify({ dumps: pins }))
}

const localFile = (local: Local, content: string, name: string) =>
  join(local.catalog, shaOf(content), name)

/** A fake VPS that keeps the databases `live` and `previous`. */
function aVps({
  live = 'v1',
  previous,
}: { live?: string; previous?: string } = {}) {
  const vps = fakeVps()
  const db = join(vps.paths.data, 'db')
  mkdirSync(db, { recursive: true })
  const swap = (now: string, before?: string) => {
    for (const version of [now, before])
      if (version) writeFileSync(join(db, `${version}.sqlite`), 'a database')
    writeFileSync(join(vps.paths.folder, 'db-live'), `${now}\n`)
    if (before)
      writeFileSync(join(vps.paths.folder, 'db-previous'), `${before}\n`)
  }
  swap(live, previous)
  return {
    ...vps,
    swap,
    stored: (content: string, name: string) =>
      join(vps.paths.catalog, shaOf(content), name),
    /** What was sent or received since the last look. */
    transfers: () => vps.calls().filter((c) => /^(send|receive) /.test(c)),
  }
}

function store(
  argv: string[],
  vps: ReturnType<typeof aVps>,
  local: Local,
  {
    through = vps.vps,
    env = ENV,
  }: { through?: Vps; env?: Record<string, string> } = {},
) {
  const said: string[] = []
  runCommand({
    argv,
    env,
    connect: () => through,
    say: (line) => said.push(line),
    local,
    paths: vps.paths,
  })
  return said.join('\n')
}

describe.skipIf(NO_BASH)('catalog:store', () => {
  it('checks a file bigger than what it reads at a time, to its last byte', () => {
    const vps = aVps()
    const local = aMachine()
    const big = 'a'.repeat(8 * 1024 ** 2 + 1)
    const dumps = { 'embeddings.jsonl.gz': big }
    pin(local, dumps)
    store(['send'], vps, local)
    const file = vps.stored(big, 'embeddings.jsonl.gz')
    expect(vps.read(file)).toBe(big)

    writeFileSync(file, `${big.slice(0, -1)}b`)
    const runner = aMachine()
    pin(runner, dumps, { files: false })
    expect(() => store(['fetch'], vps, runner)).toThrow(
      'The store does not have embeddings.jsonl.gz',
    )
  })

  it('sends the dumps a runner cannot download again, and brings them back to another catalog', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)

    store(['send'], vps, local)

    for (const [name, content] of Object.entries(DUMPS))
      expect(vps.read(vps.stored(content, name))).toBe(
        PRIVATE.includes(name) ? content : null,
      )

    const runner = aMachine()
    pin(runner, DUMPS, { files: false })
    store(['fetch'], vps, runner)

    for (const [name, content] of Object.entries(DUMPS)) {
      const file = localFile(runner, content, name)
      expect(existsSync(file) && readFileSync(file, 'utf8')).toBe(
        PRIVATE.includes(name) && content,
      )
    }
  })
})

/** `through` a connection that drops in the middle of the file `name`. */
const dropsAt = (vps: ReturnType<typeof aVps>, name: string): Vps => {
  const half = (from: string, to: string) => {
    writeFileSync(to, readFileSync(from, 'utf8').slice(0, 2))
    throw new Error('rsync failed (exited with 255); run it again to resume.')
  }
  return {
    ...vps.vps,
    send: (file, to) =>
      file.endsWith(name) ? half(file, to) : vps.vps.send(file, to),
    receive: (from, to) =>
      from.endsWith(name) ? half(from, to) : vps.vps.receive(from, to),
  }
}

/** `through` a connection that garbles the file `name`. */
const garbles = (vps: ReturnType<typeof aVps>, name: string): Vps => ({
  ...vps.vps,
  send: (file, to) =>
    file.endsWith(name) ? writeFileSync(to, 'garbage') : vps.vps.send(file, to),
  receive: (from, to) =>
    from.endsWith(name)
      ? writeFileSync(to, 'garbage')
      : vps.vps.receive(from, to),
})

const names = (transfers: string[]) =>
  transfers.map((line) =>
    line
      .split(/[ /]/)
      .at(-1)!
      .replace(/\.part$/, ''),
  )

describe.skipIf(NO_BASH)('catalog:store after an interruption', () => {
  it('sends only what the VPS does not have whole, and pins nothing before it is all there', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    const through = dropsAt(vps, 'wikidata-ids.json.gz')

    expect(() => store(['send'], vps, local, { through })).toThrow(/resume/)
    expect(readdirSync(join(vps.paths.catalog, 'manifests'))).toEqual([])
    vps.transfers()
    store(['send'], vps, local)

    expect(names(vps.transfers())).toEqual([
      'wikidata-ids.json.gz',
      'wikipedia-competicoes.json.gz',
    ])
    expect(readdirSync(join(vps.paths.catalog, 'manifests'))).toEqual(['v1'])
    expect(vps.read(vps.stored('ids', 'wikidata-ids.json.gz'))).toBe('ids')
  })

  it('fetches only what this machine does not have whole', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    store(['send'], vps, local)
    const runner = aMachine()
    pin(runner, DUMPS, { files: false })
    const through = dropsAt(vps, 'wikidata-ids.json.gz')

    expect(() => store(['fetch'], vps, runner, { through })).toThrow(/resume/)
    writeFileSync(localFile(runner, 'extras', 'tmdb-extras.jsonl.gz'), 'bad')
    vps.transfers()
    store(['fetch'], vps, runner)

    expect(names(vps.transfers())).toEqual([
      'tmdb-extras.jsonl.gz',
      'wikidata-ids.json.gz',
      'wikipedia-competicoes.json.gz',
    ])
    expect(
      readFileSync(localFile(runner, 'extras', 'tmdb-extras.jsonl.gz'), 'utf8'),
    ).toBe('extras')
  })
})

describe.skipIf(NO_BASH)('catalog:store with a file that is not right', () => {
  it('neither side keeps one that arrived with another SHA-256', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    const name = 'wikidata-ids.json.gz'

    expect(() =>
      store(['send'], vps, local, { through: garbles(vps, name) }),
    ).toThrow(`${name} did not arrive whole`)
    expect(vps.read(vps.stored('ids', name))).toBeNull()
    expect(vps.read(`${vps.stored('ids', name)}.part`)).toBeNull()
    store(['send'], vps, local)

    const runner = aMachine()
    pin(runner, DUMPS, { files: false })
    expect(() =>
      store(['fetch'], vps, runner, { through: garbles(vps, name) }),
    ).toThrow(`${name} did not arrive whole`)
    expect(existsSync(localFile(runner, 'ids', name))).toBe(false)
    expect(existsSync(`${localFile(runner, 'ids', name)}.part`)).toBe(false)
  })

  it('refuses to send a dump this machine does not have as pinned, before the VPS', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    writeFileSync(localFile(local, 'ids', 'wikidata-ids.json.gz'), 'other')

    expect(() => store(['send'], vps, local)).toThrow(
      'wikidata-ids.json.gz is not in this catalog as the manifest pins it',
    )
    expect(vps.calls()).toEqual([])
  })
})

describe.skipIf(NO_BASH)('catalog:store before any transfer', () => {
  it('refuses to fetch when the store lacks a pinned dump or has it corrupt, before any transfer', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    store(['send'], vps, local)
    writeFileSync(vps.stored('ids', 'wikidata-ids.json.gz'), 'rotten')
    vps.calls()

    const runner = aMachine()
    pin(runner, DUMPS, { files: false })
    expect(() => store(['fetch'], vps, runner)).toThrow(
      'The store does not have wikidata-ids.json.gz',
    )
    expect(vps.transfers()).toEqual([])
    // Sending again mends it.
    store(['send'], vps, local)
    expect(vps.read(vps.stored('ids', 'wikidata-ids.json.gz'))).toBe('ids')
  })

  it('a manifest that could break out of the script stops before the VPS', () => {
    const vps = aVps()
    const local = aMachine()
    const write = (name: string, sha256: string) =>
      writeFileSync(
        local.versions,
        JSON.stringify({ dumps: { [name]: { sha256, bytes: 3 } } }),
      )
    write('tmdb-$(reboot).gz', shaOf('x'))
    expect(() => store(['fetch'], vps, local)).toThrow(/does not pin/)
    write('tmdb-extras.jsonl.gz', '../../data')
    expect(() => store(['fetch'], vps, local)).toThrow(/does not pin/)
    pin(local, DUMPS)
    expect(() => store(['send', '--database', '../v1'], vps, local)).toThrow(
      /is not a database version/,
    )
    expect(vps.calls()).toEqual([])
  })
})

describe.skipIf(NO_BASH)('catalog:store send and the disk', () => {
  const PENDING = PRIVATE.reduce(
    (total, name) => total + DUMPS[name as keyof typeof DUMPS].length,
    0,
  )
  const DATABASE = 'a database, the bigger one'.length

  /** The live database is the small one; the next may be like the other. */
  function aFullVps(free: number) {
    const vps = aVps({ live: 'v2', previous: 'v1' })
    writeFileSync(
      join(vps.paths.data, 'db', 'v1.sqlite'),
      'a database, the bigger one',
    )
    vps.freeBytes(free)
    return vps
  }

  it('refuses when the next database would not fit beside the live and the previous ones', () => {
    const vps = aFullVps(GB + PENDING + DATABASE - 1)
    const local = aMachine()
    pin(local, DUMPS)

    expect(() => store(['send'], vps, local)).toThrow(
      /The VPS has \d+ bytes free, and needs \d+/,
    )
    expect(vps.transfers()).toEqual([])
    expect(existsSync(vps.paths.catalog)).toBe(false)
  })

  it('goes on when it fits, counting only what is still to go up', () => {
    const vps = aFullVps(GB + PENDING + DATABASE)
    const local = aMachine()
    pin(local, DUMPS)
    const through = dropsAt(vps, 'wikidata-ids.json.gz')
    expect(() => store(['send'], vps, local, { through })).toThrow(/resume/)

    // Two dumps and two bytes of the third are there.
    vps.freeBytes(GB + 'ds'.length - 1 + 'competitions'.length + DATABASE - 1)
    expect(() => store(['send'], vps, local)).toThrow(/bytes free/)
    vps.freeBytes(GB + 1 + 'competitions'.length + DATABASE)
    store(['send'], vps, local)
    expect(vps.read(vps.stored('ids', 'wikidata-ids.json.gz'))).toBe('ids')
  })

  it('refuses when no database is live', () => {
    const vps = aVps()
    rmSync(join(vps.paths.folder, 'db-live'))
    const local = aMachine()
    pin(local, DUMPS)

    expect(() => store(['send'], vps, local)).toThrow(/No database is live/)
    expect(existsSync(vps.paths.catalog)).toBe(false)
  })
})

const ids = (content: string) => ({
  ...DUMPS,
  'wikidata-ids.json.gz': content,
})
const NAME = 'wikidata-ids.json.gz'

/** A VPS that got a manifest per database of `versions`, each sent before
 * its swap. */
function afterWeeks(versions: string[]) {
  const vps = aVps({ live: 'v1' })
  const local = aMachine()
  const send = (version: string) => {
    pin(local, ids(`ids of ${version}`))
    return store(['send', '--database', version], vps, local)
  }
  versions.forEach((version, i) => {
    send(version)
    vps.swap(version, versions[i - 1])
  })
  const kept = () =>
    ['v1', 'v2', 'v3', 'v4', 'v5'].filter((version) =>
      existsSync(vps.stored(`ids of ${version}`, NAME)),
    )
  return { vps, local, send, kept }
}

describe.skipIf(NO_BASH)('catalog:store send prunes', () => {
  it('what no manifest in use names, and never what the live and the previous one do', () => {
    const { vps, send, kept } = afterWeeks(['v1', 'v2'])

    const said = send('v3')

    // Not swapped in yet: v1 is still what a rollback goes to.
    expect(kept()).toEqual(['v1', 'v2', 'v3'])
    expect(said).not.toContain('Deleted')
    vps.swap('v3', 'v2')
    expect(send('v4')).toContain(`Deleted ${NAME}`)
    expect(kept()).toEqual(['v2', 'v3', 'v4'])
    // The dumps every manifest shares stay.
    expect(vps.read(vps.stored('vectors', 'embeddings.jsonl.gz'))).toBe(
      'vectors',
    )
    expect(
      readdirSync(join(vps.paths.catalog, 'manifests')).toSorted(),
    ).toEqual(['v2', 'v3', 'v4'])
  })

  it('what a run that never went live left, and keeps the live one through many of them', () => {
    const { send, kept } = afterWeeks(['v1', 'v2'])

    send('v3')
    send('v4')
    send('v5')

    expect(kept()).toEqual(['v1', 'v2', 'v5'])
  })

  it('nothing while it does not know the manifest of the live or the previous database', () => {
    const { vps, send, kept } = afterWeeks(['v1', 'v2'])
    vps.swap('by-hand', 'v2')

    expect(send('v3')).toContain(
      'No dump is deleted: the store does not have the manifest of the database by-hand.',
    )

    expect(kept()).toEqual(['v1', 'v2', 'v3'])
  })

  it('refuses another manifest for a database the VPS keeps', () => {
    const { vps, local, kept } = afterWeeks(['v1', 'v2'])
    vps.calls()
    pin(local, ids('ids of v3'))

    for (const argv of [['send'], ['send', '--database', 'v1']])
      expect(() => store(argv, vps, local)).toThrow(
        /already has another manifest for the database v[12]/,
      )
    expect(vps.transfers()).toEqual([])
    expect(kept()).toEqual(['v1', 'v2'])
  })
})

/** The sources' cache of this machine: what the update asks the TMDB, and
 * what is nobody else's business. */
function aCache(file: string) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE respostas (fonte TEXT NOT NULL, chave TEXT NOT NULL, corpo TEXT NOT NULL,
      obtido_em TEXT NOT NULL, expira_em TEXT NOT NULL, PRIMARY KEY (fonte, chave));
    CREATE TABLE predictions (person TEXT);
    INSERT INTO predictions VALUES ('vera');`)
  const add = db.prepare(
    "INSERT INTO respostas VALUES (?, ?, '{}', '2026-12-01', '2027-06-01')",
  )
  for (const [source, key] of [
    ['tmdb', 'find-tt0000002-pt-BR'],
    ['tmdb', 'extras-12'],
    ['tmdb', 'colecao-7'],
    ['tmdb', 'extras-tv-12'],
    ['tmdb', 'busca-something someone typed'],
    ['omdb', 'tt0000002'],
  ] as const)
    add.run(source, key)
  db.close()
}

const rowsOf = (file: string, sql: string) => {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db
      .prepare(sql)
      .all()
      .map((row) => Object.values(row)[0])
  } finally {
    db.close()
  }
}

describe.skipIf(NO_BASH)("catalog:store and the sources' cache", () => {
  it('carries only what the update asks the TMDB, never what is of a Pessoa', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    aCache(local.cache)
    store(['send'], vps, local)

    const runner = aMachine()
    pin(runner, DUMPS, { files: false })
    store(['fetch'], vps, runner)

    expect(rowsOf(runner.cache, 'SELECT chave FROM respostas')).toEqual([
      'colecao-7',
      'extras-12',
      'find-tt0000002-pt-BR',
    ])
    expect(
      rowsOf(
        runner.cache,
        "SELECT name FROM sqlite_master WHERE type = 'table'",
      ),
    ).toEqual(['respostas'])
  })

  it('keeps one in the store, the last, and sends none that did not change', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    aCache(local.cache)
    store(['send'], vps, local)
    vps.transfers()
    store(['send'], vps, local)
    expect(vps.transfers()).toEqual([])

    const db = new DatabaseSync(local.cache)
    db.exec('UPDATE respostas SET corpo = \'{"id":1}\'')
    db.close()
    store(['send'], vps, local)

    const caches = readdirSync(vps.paths.catalog).filter((sha) =>
      existsSync(join(vps.paths.catalog, sha, 'sources-cache.sqlite')),
    )
    expect(caches).toHaveLength(1)
    // A machine without one leaves the store's.
    rmSync(local.cache)
    store(['send'], vps, local)
    expect(readdirSync(vps.paths.catalog)).toContain(caches[0])
  })
})

describe.skipIf(NO_BASH)("catalog:store fetch and the sources' cache", () => {
  it('never replaces the one a machine already has', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    aCache(local.cache)
    store(['send'], vps, local)

    const said = store(['fetch'], vps, local)

    expect(said).toContain("This machine's sources' cache stays as it is.")
    expect(rowsOf(local.cache, 'SELECT person FROM predictions')).toEqual([
      'vera',
    ])
  })
})

describe.skipIf(NO_BASH)('catalog:store --dry-run', () => {
  it('says what would go up and what would be deleted, and touches nothing', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    aCache(local.cache)

    const first = store(['send', '--dry-run'], vps, local)

    expect(first).toContain('wikidata-ids.json.gz goes to the store')
    expect(first).toContain('sources-cache.sqlite goes to the store')
    expect(existsSync(vps.paths.catalog)).toBe(false)
    expect(vps.transfers()).toEqual([])

    store(['send'], vps, local)
    pin(local, { ...DUMPS, 'wikidata-ids.json.gz': 'newer' })
    store(['send', '--database', 'v2'], vps, local)
    pin(local, { ...DUMPS, 'wikidata-ids.json.gz': 'newest' })
    vps.calls()
    const tree = () =>
      readdirSync(vps.paths.folder, {
        recursive: true,
        encoding: 'utf8',
      }).toSorted()
    const before = tree()

    const said = store(['send', '--database', 'v3', '--dry-run'], vps, local)

    expect(said).toContain('Would delete wikidata-ids.json.gz')
    expect(said.match(/Would delete/g)).toHaveLength(1)
    expect(vps.transfers()).toEqual([])
    expect(tree()).toEqual(before)
  })

  it('says what would come down, and brings nothing', () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    aCache(local.cache)
    store(['send'], vps, local)
    vps.calls()
    const runner = aMachine()
    pin(runner, DUMPS, { files: false })

    const said = store(['fetch', '--dry-run'], vps, runner)

    expect(said).toContain('embeddings.jsonl.gz comes from the store')
    expect(said).toContain('sources-cache.sqlite comes from the store')
    expect(vps.transfers()).toEqual([])
    expect(existsSync(runner.catalog)).toBe(false)
    expect(existsSync(dirname(runner.cache))).toBe(false)
  })
})

describe('the command line of catalog:store', () => {
  const never = () => {
    throw new Error('This run should not reach the VPS.')
  }
  const run =
    (argv: string[], env: Record<string, string> = ENV) =>
    () => {
      const local = aMachine()
      pin(local, DUMPS)
      runCommand({ argv, env, connect: never, say: never, local })
    }

  it('gets the usage for anything it does not know', () => {
    for (const argv of [
      [],
      ['push'],
      ['send', 'fetch'],
      ['send', '--now'],
      ['send', '--database', ''],
      ['fetch', '--database', 'v1'],
    ])
      expect(run(argv)).toThrow(/^Usage: /)
  })

  it('names the missing variable, and says so before it reads the catalog', () => {
    expect(run(['send'], {})).toThrow('VPS_HOST is missing.')
  })
})

it.skipIf(NO_BASH)(
  'no line of catalog:store has the host, the key or a path of this machine',
  () => {
    const vps = aVps()
    const local = aMachine()
    pin(local, DUMPS)
    aCache(local.cache)
    const runner = aMachine()
    pin(runner, DUMPS, { files: false })

    const said = [
      store(['send', '--dry-run'], vps, local),
      store(['send'], vps, local),
      store(['fetch', '--dry-run'], vps, runner),
      store(['fetch'], vps, runner),
    ].join('\n')

    for (const secret of [
      'vps.example',
      '/keys/',
      dirname(local.versions),
      'vera',
    ])
      expect(said).not.toContain(secret)
  },
)
