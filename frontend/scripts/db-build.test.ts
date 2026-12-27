// `db:publish --build` refuses a filmes-dados it must not build from (#258),
// on real git repositories in a temporary folder.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import {
  buildDatabase,
  checkDataCheckout,
  headOf,
  localPaths,
  type Runner,
} from './db-build.ts'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

/** git with a fixed author and nothing of the caller's `GIT_*`. */
function git(cwd: string, ...args: string[]) {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(process.env))
    if (!name.startsWith('GIT_')) env[name] = value
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.org',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.org',
    },
  })
}

/** A remote with one commit, the local clone `data`, and a second clone
 * that stands for the VPS. */
function aDataCheckout() {
  const root = tempFolder('data-checkout')
  const remote = join(root, 'remote.git')
  git(root, 'init', '--quiet', '--bare', '-b', 'master', remote)
  const vps = join(root, 'vps')
  git(root, 'clone', '--quiet', remote, vps)
  git(vps, 'commit', '--quiet', '--allow-empty', '-m', 'first')
  git(vps, 'push', '--quiet', 'origin', 'HEAD:master')
  const data = join(root, 'data')
  git(root, 'clone', '--quiet', remote, data)
  return { root, data, vps }
}

const check = (data: string) => {
  const said: string[] = []
  checkDataCheckout(data, (line) => said.push(line))
  return said
}

describe('checkDataCheckout', () => {
  it('lets a checkout up to date with its remote build', () => {
    const { data } = aDataCheckout()
    expect(check(data)).toEqual([])
  })

  it('refuses a checkout behind what the VPS pushed, and says to pull', () => {
    const { data, vps } = aDataCheckout()
    git(vps, 'commit', '--quiet', '--allow-empty', '-m', 'a Nota')
    git(vps, 'commit', '--quiet', '--allow-empty', '-m', 'a Sessão')
    git(vps, 'push', '--quiet', 'origin', 'HEAD:master')

    expect(() => check(data)).toThrow(
      `${data} is 2 commits behind its remote: git -C ${data} pull, then build.`,
    )
  })

  it('refuses a checkout with uncommitted changes', () => {
    const { data } = aDataCheckout()
    writeFileSync(join(data, 'olga.md'), '---\nname: Olga\n---\n')

    expect(() => check(data)).toThrow(
      `${data} has uncommitted changes: commit or discard them, then build.`,
    )
  })

  it('builds a folder that is not a checkout of its own as it is', () => {
    const { root, data } = aDataCheckout()
    const inside = join(data, 'people')
    mkdirSync(inside)
    const plain = join(root, 'plain')
    mkdirSync(plain)

    expect(check(inside)).toEqual([
      `${inside} is not a git checkout of its own: built as it is`,
    ])
    expect(check(plain)).toEqual([
      `${plain} is not a git checkout of its own: built as it is`,
    ])
  })
})

describe('checkDataCheckout on Windows', () => {
  it('refuses a checkout whose line ends git changed', () => {
    const { root, vps } = aDataCheckout()
    writeFileSync(join(vps, 'olga.md'), '---\nname: Olga\n---\n')
    git(vps, 'add', 'olga.md')
    git(vps, 'commit', '--quiet', '-m', 'Olga')
    git(vps, 'push', '--quiet', 'origin', 'HEAD:master')
    const clone = (name: string, autocrlf: boolean) => {
      const data = join(root, name)
      const config = `core.autocrlf=${autocrlf}`
      git(root, 'clone', '-q', '-c', config, join(root, 'remote.git'), data)
      return data
    }

    const changed = clone('changed', true)
    expect(() => check(changed)).toThrow(
      `${changed} has CRLF line ends: clone it again with git clone -c core.autocrlf=false, then build.`,
    )
    expect(check(clone('whole', false))).toEqual([])
  })

  it.runIf(process.platform === 'win32')(
    'knows a checkout by another spelling of its path',
    () => {
      const { data } = aDataCheckout()
      const other = data.replace(/^[a-z]:/i, (drive) =>
        drive === drive.toLowerCase()
          ? drive.toUpperCase()
          : drive.toLowerCase(),
      )
      expect(check(other)).toEqual([])
    },
  )
})

describe('headOf', () => {
  it("is the checkout's commit", () => {
    const { vps } = aDataCheckout()
    expect(headOf(vps)).toBe(git(vps, 'rev-parse', 'HEAD').trim())
  })
})

describe('the engine’s own processes', () => {
  const KEYS = {
    VPS_HOST: 'vps',
    VPS_SSH_KEY: 'a key',
    CLOUDFLARE_API_TOKEN: 'a token',
    FILMES_SOURCE_MAPS_KEY: 'a key',
    FILMES_DATA_KEY: 'a key',
    FILMES_TMDB_CHAVE: 'a key',
    GH_TOKEN: 'a token',
    // One that nobody thought of.
    SOMETHING_NEW: 'a key',
  }

  it('get what they read and none of the caller’s keys', () => {
    const given: Record<string, string | undefined>[] = []
    const paths = {
      database: resolve('/db.sqlite'),
      catalog: resolve('/dumps'),
      versions: resolve('/config/catalog-versions.json'),
      cache: resolve('/db-cache.sqlite'),
    }
    const env = { PATH: '/bin', FILMES_CATALOGO: '/dumps', ...KEYS }
    const run: Runner = (_command, _args, options) => {
      given.push(options.env)
      return { status: 0, stdout: JSON.stringify(paths), stderr: '' }
    }
    buildDatabase({
      data: '/data',
      config: '/config',
      database: '/db.sqlite',
      env,
      run,
    })
    expect(localPaths({ config: '/config', env, run })).toEqual(paths)
    const both = {
      PATH: '/bin',
      FILMES_CATALOGO: '/dumps',
      FILMES_CONFIG: '/config',
    }
    expect(given).toEqual([
      { ...both, FILMES_DADOS: '/data', FILMES_BANCO: '/db.sqlite' },
      both,
    ])
  })

  it('say where this machine keeps its files, or why not', () => {
    const { config } = useFixture()
    const env = {
      PATH: process.env.PATH,
      FILMES_BANCO: '/here/db.sqlite',
      FILMES_CATALOGO: '/dumps',
    }
    expect(localPaths({ config, env })).toEqual({
      database: resolve('/here/db.sqlite'),
      catalog: resolve('/dumps'),
      versions: join(config, 'catalog-versions.json'),
      cache: resolve('/here/db-cache.sqlite'),
    })
    expect(() => localPaths({ config: '/nowhere', env })).toThrow(
      /could not say where its files are/,
    )
  })
})
