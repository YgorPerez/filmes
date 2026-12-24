// What `.githooks/pre-push` runs, like pesquisa-relacionamentos'
// `verify-push.ts` (its ADR 0020, from the Festival dos Macacos). Git passes the remote in the arguments and, on stdin, one line
// per ref the push updates: `<local ref> <local sha> <remote ref> <remote
// sha>`. Everything here comes from those lines, never from HEAD.
//
// - Deleting a branch passes with nothing. Deleting `master` does not.
// - Every other ref goes through the suppressions audit
//   (`.github/scripts/suppressions.ts`) against the target branch: the remote
//   branch the commit is closest to, `master` or a `spec/*`.
// - Tests run in CI. The hook never starts a test runner.
// - `master` only moves forward.
// - A commit the remote does not have yet, with an author or committer e-mail
//   at a `filmes.refusedEmailDomain`, refuses the push (#1501, #2690).
// - A commit or tag that descends from a `filmes.refusedRoot`, or is one, does
//   not go to `origin` (#2690).
//
// The refused domains and roots belong to the machine, so they come from the
// clone's `.git/config`, which every worktree shares. With none set, a rule is
// off.
// `scripts/install-hooks.ts` says how to set them.
//
// A hook belongs to the client: `git push --no-verify` skips it, and the
// server checks none of this. It catches mistakes, not someone set on getting
// through.
//
// Runs on plain `node`, without `node_modules`.

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { envWithoutHookGit } from './git-env.ts'

const MAIN = 'refs/heads/master'
const ZERO = /^0+$/
const FULL_HASH = /^([0-9a-f]{40}|[0-9a-f]{64})$/

/** The commits whose author or committer e-mail is at one of `domains`, from
 * `git log --format='%h %ae %ce'` lines. */
function commitsAtDomains(log: string, domains: readonly string[]): string[] {
  return log
    .split('\n')
    .map((l) => l.toLowerCase().split(' '))
    .filter(([, ...emails]) =>
      emails.some((e) => domains.some((d) => e.endsWith(`@${d}`))),
    )
    .map(([hash = '']) => hash)
}

/** The remote branch the commit is closest to: the one with the fewest
 * commits between the merge-base and it. A ticket branches off a `spec/*`,
 * and a spec off `master`. */
export function chooseTarget(
  candidates: readonly { ref: string; ahead: number }[],
): string | null {
  return [...candidates].sort((a, b) => a.ahead - b.ahead)[0]?.ref ?? null
}

export type Run = (command: string[], folder: string) => number | null

export function verifyPush({
  root,
  remote,
  input,
  run,
  say,
}: {
  root: string
  remote: string
  input: string
  run: Run
  say: (text: string) => void
}) {
  const git = (...args: string[]) =>
    spawnSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      env: envWithoutHookGit(),
    })
  const line = (...args: string[]) => git(...args).stdout.trim()
  /** Every value of `key` in the clone's own config. */
  const configured = (key: string) =>
    line('config', '--local', '--get-all', key)
      .toLowerCase()
      .split('\n')
      .map((value) => value.trim())
      .filter(Boolean)
  const refusedDomains = configured('filmes.refusedEmailDomain').map((d) =>
    d.replace(/^@/, ''),
  )
  const refusedRoots =
    remote === 'origin' ? configured('filmes.refusedRoot') : []
  let fetched = false
  let refused = false

  /** Fetches the remote's `master` and `spec/*`, once per push. */
  const fetchTargets = () => {
    if (fetched) return
    fetched = true
    const result = git(
      'fetch',
      '--quiet',
      '--no-tags',
      remote,
      `+refs/heads/master:refs/remotes/${remote}/master`,
      `+refs/heads/spec/*:refs/remotes/${remote}/spec/*`,
    )
    if (result.status !== 0)
      say(`could not fetch from ${remote}: ${result.stderr.trim()}`)
  }

  const targetOf = (sha: string, ref: string) => {
    if (ref === MAIN) return `${remote}/master`
    const own = `${remote}/${ref.replace(/^refs\/heads\//, '')}`
    const candidates = line(
      'for-each-ref',
      '--format=%(refname:short)',
      `refs/remotes/${remote}/master`,
      `refs/remotes/${remote}/spec/`,
    )
      .split('\n')
      .filter((r) => r && r !== own)
      .flatMap((r) => {
        const base = line('merge-base', r, sha)
        if (!base) return []
        return [
          {
            ref: r,
            ahead: Number(line('rev-list', '--count', `${base}..${sha}`)),
          },
        ]
      })
    return chooseTarget(candidates)
  }

  for (const text of input.split(/\r?\n/).filter((l) => l.trim())) {
    const [, sha = '', ref = ''] = text.trim().split(/\s+/)
    if (ZERO.test(sha)) {
      if (ref === MAIN) {
        say('deleting master is not allowed.')
        refused = true
      } else say(`${ref}: deleting needs nothing.`)
      continue
    }
    // Before the target: a refused root may share no history with `master`.
    for (const refusedRoot of refusedRoots) {
      if (!FULL_HASH.test(refusedRoot)) {
        say(
          `${ref}: filmes.refusedRoot has "${refusedRoot}", which is not a full commit hash, so it cannot be checked.`,
        )
        refused = true
        continue
      }
      // Git fails with another status when this clone does not have the root:
      // then nothing here descends from it.
      if (git('merge-base', '--is-ancestor', refusedRoot, sha).status === 0) {
        say(
          `${ref}: ${sha.slice(0, 7)} descends from ${refusedRoot.slice(0, 7)}, a root this clone refuses to push to origin (filmes.refusedRoot). ` +
            'Push a commit without that history.',
        )
        refused = true
      }
    }
    fetchTargets()
    const target = targetOf(sha, ref)
    if (target === null) {
      say(`${ref}: found neither master nor a spec/* on ${remote}; refusing.`)
      refused = true
      continue
    }
    const targetSha = line('rev-parse', target)
    say(`${ref} ← ${sha.slice(0, 7)}: target ${target}`)

    const refusedEmails = commitsAtDomains(
      line('log', '--format=%h %ae %ce', sha, '--not', `--remotes=${remote}`),
      refusedDomains,
    )
    if (refusedEmails.length > 0) {
      say(
        `${ref}: ${refusedEmails.join(', ')} carry an e-mail at a domain this clone refuses (filmes.refusedEmailDomain). ` +
          'Set another one (`git config user.email <address>`) ' +
          `and rewrite them: \`git rebase --exec 'git commit --amend --no-edit --reset-author' ${target}\`.`,
      )
      refused = true
    }

    if (
      run(
        [
          'node',
          '.github/scripts/suppressions.ts',
          '--base',
          targetSha,
          '--target',
          sha,
        ],
        root,
      ) !== 0
    ) {
      say(`${ref}: the suppressions audit refused ${sha.slice(0, 7)}.`)
      refused = true
    }

    if (
      ref === MAIN &&
      git('merge-base', '--is-ancestor', targetSha, sha).status !== 0
    ) {
      say(
        `master: the one on ${remote} (${targetSha.slice(0, 7)}) is not an ancestor of ${sha.slice(0, 7)}. master does not accept force.`,
      )
      refused = true
    }
  }
  if (refused) say('Push refused. Fix the issues above before pushing again.')
  return { refused }
}

if (import.meta.main) {
  const { refused } = verifyPush({
    root: process.cwd(),
    remote: process.argv[2] ?? 'origin',
    input: readFileSync(0, 'utf8'),
    run: (command, folder) =>
      spawnSync(command[0] as string, command.slice(1), {
        cwd: folder,
        env: envWithoutHookGit(),
        // Output goes to stderr: the hook's stdout belongs to git.
        stdio: ['ignore', 2, 2],
        shell: process.platform === 'win32',
      }).status,
    say: (text) => console.error(`[pre-push] ${text}`),
  })
  process.exit(refused ? 1 : 0)
}
