import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { envWithoutHookGit } from '../../scripts/git-env.ts'

function repository() {
  const cwd = tempFolder('rehearse')
  const options = {
    cwd,
    env: { ...envWithoutHookGit(), GITHUB_STEP_SUMMARY: join(cwd, 'summary') },
    windowsHide: true,
    encoding: 'utf8',
  } as const
  const git = (...args: string[]) => execFileSync('git', args, options).trim()
  const write = (body: string) => writeFileSync(join(cwd, 'a file'), body)
  const commit = (body: string) => {
    write(body)
    git('add', '.')
    git('commit', '-qm', body)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'master')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.org')
  const master = commit('base')
  git('update-ref', 'refs/remotes/origin/master', master)
  git('switch', '-qc', 'spec/test')
  const spec = commit('spec')
  git('update-ref', 'refs/remotes/origin/spec/test', spec)
  const run = (...args: string[]) =>
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, 'merge-rehearsal.ts'), ...args],
      options,
    )
  return { cwd, run, master, spec, git, write, commit }
}

test('reports the fetched tips for a clean integration', () => {
  const { run, master, spec } = repository()
  expect(JSON.parse(run('spec/test', '--json'))).toMatchObject({
    master,
    spec,
    status: 'clean',
    paths: [],
  })
})

test('lists conflicts without touching the dirty checkout, index or refs', () => {
  const { run, git, write, commit, master, spec } = repository()
  git('switch', '-q', 'master')
  const next = commit('other')
  git('update-ref', 'refs/remotes/origin/master', next, master)
  write('staged')
  git('add', '.')
  write('unstaged')
  const state = () => [
    git('symbolic-ref', 'HEAD'),
    git('show-ref'),
    git('diff'),
    git('diff', '--cached'),
  ]
  const before = state()
  expect(JSON.parse(run('spec/test', '--json'))).toMatchObject({
    master: next,
    spec,
    status: 'conflicting',
    paths: ['a file'],
  })
  const summary = run('spec/test')
  for (const part of [next, spec, 'conflicting', 'a file'])
    expect(summary).toContain(part)
  expect(state()).toEqual(before)
})

test('a missing remote ref is unavailable even when a local branch exists', () => {
  const { run, git } = repository()
  git('update-ref', '-d', 'refs/remotes/origin/spec/test')
  expect(JSON.parse(run('spec/test', '--json'))).toMatchObject({
    status: 'unavailable',
    spec: null,
    reason: 'missing spec/test',
  })
})

test('a moved tip invalidates the planned pair and asks for another rehearsal', () => {
  const { run, master, spec, git, commit } = repository()
  const moved = commit('new')
  git('update-ref', 'refs/remotes/origin/spec/test', moved)
  expect(JSON.parse(run('spec/test', '--json', master, spec))).toMatchObject({
    status: 'stale',
    master,
    spec: moved,
    reason: 'tips changed, rerun with current tips',
  })
})

test('nightly skips the last completed pair but checks a master-only move', () => {
  const { cwd, run, master, spec, git, commit } = repository()
  const nightly = (head: string, previous = '[]') => {
    writeFileSync(join(cwd, 'last.json'), previous)
    return JSON.parse(
      run(
        '--nightly',
        JSON.stringify({ master: head, 'spec/test': spec }),
        'last.json',
      ),
    )
  }
  const first = nightly(master)
  expect(first).toMatchObject([{ status: 'clean', master, spec }])
  const previous = JSON.stringify(first)
  expect(nightly(master, previous)).toMatchObject([{ reused: true }])
  git('switch', '-q', 'master')
  const next = commit('new master')
  git('update-ref', 'refs/remotes/origin/master', next)
  expect(nightly(next, previous)).toMatchObject([
    { status: 'conflicting', master: next, spec },
  ])
})
