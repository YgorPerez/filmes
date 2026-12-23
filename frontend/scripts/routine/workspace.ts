// The routine's own clone, and the git it is read with (#2933). The agent works over it in the sandbox and never
// changes it: its files come back as a tree, written by the git and the settings of this side.

import { execFile } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Change } from './gate.ts'
import { runInSandbox, type Sandbox } from './sandbox.ts'

const AUTHOR = {
  name: 'Ygor Perez de Oliveira',
  email: '54226652+YgorPerez@users.noreply.github.com',
}
const INDEX = 'routine-index'
/** No setting of this machine or of another session has a say. */
const QUIET = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }

const execute = promisify(execFile)

export type Ran = { stdout: string; stderr: string }
export type Execute = (
  command: string,
  args: readonly string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number },
) => Promise<Ran>

/** Runs a command of this side. It throws with what the command said. */
export const run: Execute = async (command, args, options = {}) => {
  const { cwd, env = process.env, timeoutMs = 10 * 60_000 } = options
  return execute(command, [...args], {
    cwd,
    env,
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  })
}

/** One at a time, in order: this PC has other work. */
export async function inTurn<A, B>(
  items: readonly A[],
  each: (item: A) => Promise<B>,
): Promise<B[]> {
  if (items.length === 0) return []
  const first = await each(items[0]!)
  return [first, ...(await inTurn(items.slice(1), each))]
}

/** The clone as the steps use it. */
export type Repository = Pick<
  Workspace,
  | 'checkout'
  | 'git'
  | 'fetch'
  | 'update'
  | 'isAncestor'
  | 'commitOf'
  | 'commitFile'
  | 'changes'
  | 'place'
  | 'alreadySays'
  | 'push'
>

export class Workspace {
  readonly checkout: string
  /** Asked for only when GitHub is reached, and never written down. */
  private readonly token: () => Promise<string>
  constructor(checkout: string, token: () => Promise<string>) {
    this.checkout = checkout
    this.token = token
  }

  git = (...args: string[]) => this.gitWith({}, ...args)

  private async gitWith(env: Record<string, string>, ...args: string[]) {
    const { stdout } = await run('git', args, {
      cwd: this.checkout,
      env: { ...process.env, ...QUIET, ...env },
    })
    return stdout.trim()
  }

  /** git with GitHub's login, in its environment only. */
  private async remote(...args: string[]) {
    const helper = '!f() { echo username=x; echo "password=$GH_TOKEN"; }; f'
    const { stdout } = await run(
      'git',
      ['-c', `credential.helper=${helper}`, ...args],
      {
        cwd: this.checkout,
        env: {
          ...process.env,
          ...QUIET,
          GH_TOKEN: await this.token(),
          GIT_TERMINAL_PROMPT: '0',
        },
      },
    )
    return stdout.trim()
  }

  fetch = () => this.remote('fetch', '--quiet', '--prune', 'origin')

  /** Puts the clone at `commit`, the tip of `master` by default, with its
   * packages; the commit. */
  async update(commit = 'origin/master') {
    await this.fetch()
    await this.git('checkout', '--quiet', '--force', '--detach', commit)
    await this.git('clean', '-fdq')
    await run('pnpm', ['install', '--frozen-lockfile'], { cwd: this.checkout })
    return this.git('rev-parse', 'HEAD')
  }

  isAncestor = async (commit: string, of: string) =>
    this.git('merge-base', '--is-ancestor', commit, of).then(
      () => true,
      () => false,
    )

  /** What the sandbox left over the checkout, as one commit on `base`. */
  async commitOf(sandbox: Sandbox, base: string, message: string) {
    rmSync(join(this.checkout, '.git', INDEX), { force: true })
    const inside = async (...args: string[]) => {
      const { code, output, errors } = await runInSandbox(sandbox, {
        command: ['/usr/bin/git', ...args],
        // The agent left files in its home; none of them is read here.
        env: {
          ...QUIET,
          HOME: '/nowhere',
          GIT_DIR: '/git',
          GIT_WORK_TREE: this.checkout,
          GIT_INDEX_FILE: `/git/${INDEX}`,
        },
        writable: [[join(this.checkout, '.git'), '/git']],
        timeoutMs: 5 * 60_000,
      })
      if (code !== 0) throw new Error(`git ${args[0]}: ${errors.slice(-500)}`)
      return output.trim()
    }
    await inside('read-tree', base)
    await inside('add', '--all', '--', '.', ':(exclude,glob)**/node_modules/**')
    return this.commitTree(await inside('write-tree'), base, message)
  }

  private commitTree = (tree: string, parent: string, message: string) =>
    this.gitWith(
      {
        GIT_AUTHOR_NAME: AUTHOR.name,
        GIT_AUTHOR_EMAIL: AUTHOR.email,
        GIT_COMMITTER_NAME: AUTHOR.name,
        GIT_COMMITTER_EMAIL: AUTHOR.email,
      },
      'commit-tree',
      tree,
      '-p',
      parent,
      '-m',
      message,
    )

  /** A commit on `parent` that changes one file. The checkout stays. */
  async commitFile(
    parent: string,
    path: string,
    content: string,
    message: string,
  ) {
    const index = { GIT_INDEX_FILE: join(this.checkout, '.git', INDEX) }
    const file = join(this.checkout, '.git', 'routine-file')
    writeFileSync(file, content)
    const blob = await this.git('hash-object', '-w', '--no-filters', file)
    rmSync(file)
    await this.gitWith(index, 'read-tree', parent)
    await this.gitWith(
      index,
      'update-index',
      '--cacheinfo',
      `100644,${blob},${path}`,
    )
    const tree = await this.gitWith(index, 'write-tree')
    return this.commitTree(tree, parent, message)
  }

  /** The files that differ between two commits. */
  async changes(from: string, to: string): Promise<Change[]> {
    const raw = await this.git(
      'diff-tree',
      '-r',
      '-z',
      '--raw',
      '--no-renames',
      from,
      to,
    )
    const parts = raw.split('\0').filter(Boolean)
    const files = parts.flatMap((_, i) => (i % 2 ? [] : [i]))
    return inTurn(files, async (i) => {
      const [, mode = '', , , status = ''] = parts[i]!.split(' ')
      const path = parts[i + 1]!
      const diff = await this.git(
        '--literal-pathspecs',
        'diff',
        // Else git says only that a binary file differs.
        '--text',
        '--no-ext-diff',
        '--no-textconv',
        '--unified=0',
        from,
        to,
        '--',
        path,
      )
      const lines = diff.split('\n')
      // What comes before the first `@@` is git's: after it, a line that says
      // `++ x` looks like its `+++ x`.
      const added = lines
        .slice(lines.findIndex((line) => line.startsWith('@@')) + 1)
        .filter((line) => line.startsWith('+'))
        .map((line) => line.slice(1))
        .join('\n')
      return { status, mode, path, added }
    })
  }

  /** Which of `words` are in the repository at `commit`: one that is there
   * tells nobody anything. */
  async alreadySays(words: readonly string[], commit: string) {
    if (words.length === 0) return []
    const said = await this.git(
      'grep',
      '-I',
      '-h',
      '-o',
      '-i',
      '-w',
      '-F',
      '-m1',
      ...words.flatMap((word) => ['-e', word]),
      commit,
    ).catch((error: { code?: number }) => {
      if (error.code === 1) return ''
      throw error
    })
    const there = new Set(said.toLowerCase().split('\n'))
    return words.filter((word) => there.has(word))
  }

  /** Writes these files of `commit` over the checkout of a new sandbox. */
  async place(commit: string, paths: readonly string[], sandbox: Sandbox) {
    const files = join(sandbox.layer, 'files')
    mkdirSync(files, { recursive: true })
    if (paths.length === 0) return
    const archive = join(sandbox.layer, 'files.tar')
    await this.git('archive', `--output=${archive}`, commit, '--', ...paths)
    await run('tar', ['-xf', archive, '-C', files])
    rmSync(archive)
  }

  /** The branch is the routine's alone: a new try replaces the last. */
  push = (commit: string, branch: string) =>
    this.remote('push', '--quiet', 'origin', `+${commit}:refs/heads/${branch}`)
}
