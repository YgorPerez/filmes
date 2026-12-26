// What `.githooks/pre-commit` runs: fixes the format and lint of the files in
// the commit and stages the fix (#3864). Without it the CI's `auto-fix` fixes
// them in a commit of its own, which starts every check of the PR again.
//
// - Only the files of the commit, and without types: that takes seconds and
//   little memory. The CI checks the types.
// - A file that also has changes outside the commit stops it: staging the fix
//   would take them in.
// - What lint cannot fix stops the commit, with the fixes staged.
//
// `git commit --no-verify` skips it.

import { spawnSync } from 'node:child_process'
import { envWithoutHookGit } from './git-env.ts'

/** What Oxfmt formats here, and of that, what Oxlint reads. */
const FORMATTED = /\.(?:[cm]?[jt]sx?|jsonc?|css|html|ya?ml|md)$/
const LINTED = /\.[cm]?[jt]sx?$/

/** Runs a tool of the workspace over files, and gives its exit code. */
export type Tool = (args: string[], root: string) => number

export function preCommit(
  root: string,
  tool: Tool,
  /** In a hook, `GIT_INDEX_FILE` names the index of this commit, which
   * `git commit <path>` makes apart. */
  env: NodeJS.ProcessEnv = process.env,
): { ok: boolean; text: string } {
  const git = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(
      'git',
      ['--literal-pathspecs', ...args],
      { cwd: root, encoding: 'utf8', env },
    )
    if (status !== 0) throw new Error(`git ${args[0]}: ${stderr}`)
    return stdout
  }
  const names = (...args: string[]) =>
    git('diff', '--name-only', '-z', ...args)
      .split('\0')
      .filter(Boolean)
  const files = names('--cached', '--diff-filter=ACMR').filter((file) =>
    FORMATTED.test(file),
  )
  if (files.length === 0) return { ok: true, text: '' }

  const partly = names('--', ...files)
  if (partly.length > 0)
    return {
      ok: false,
      text:
        `${partly.join(', ')}: also changed outside this commit, and the fix would take that in. ` +
        'Stage the whole file, or stash the rest.',
    }

  const linted = files.filter((file) => LINTED.test(file))
  const lint = linted.length > 0 ? tool(['lint', '--fix', ...linted], root) : 0
  const format = tool(
    ['fmt', '--no-error-on-unmatched-pattern', ...files],
    root,
  )
  git('add', '--', ...files)
  return lint === 0 && format === 0
    ? { ok: true, text: '' }
    : { ok: false, text: 'fix what is above and commit again.' }
}

if (import.meta.main) {
  const vp: Tool = (args, root) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['node_modules/vite-plus/bin/vp', ...args],
      {
        cwd: root,
        encoding: 'utf8',
        // `vite.config.ts` reads it.
        env: { ...envWithoutHookGit(), FILMES_LINT_TYPES: '0' },
      },
    )
    if (status !== 0) console.error(stdout + stderr)
    return status ?? 1
  }
  const { ok, text } = preCommit(process.cwd(), vp)
  if (!ok) console.error(`[pre-commit] ${text}`)
  process.exit(ok ? 0 : 1)
}
