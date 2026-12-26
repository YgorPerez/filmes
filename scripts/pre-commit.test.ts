import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { envWithoutHookGit } from './git-env.ts'
import { preCommit, type Tool } from './pre-commit.ts'

const env = envWithoutHookGit()

function repository(files: Record<string, string>) {
  const root = tempFolder('pre-commit')
  const git = (...args: string[]) =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8', env }).stdout
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(root, name), text)
  git('add', '.')
  return { root, git }
}

/** Stands for `vp`: each file it gets has a line more. */
function fixer(exit = 0) {
  const calls: string[][] = []
  const tool: Tool = (args, root) => {
    calls.push(args)
    for (const file of args.filter((arg) => /\.\w+$/.test(arg)))
      appendFileSync(join(root, file), `// ${args[0]}\n`)
    return args[0] === 'lint' ? exit : 0
  }
  return { calls, tool }
}

it('fixes the files of the commit and stages the fix, and touches no other', () => {
  const { root, git } = repository({
    'a.ts': 'a\n',
    'b.md': 'b\n',
    'c.png': 'c',
  })
  writeFileSync(join(root, 'other.ts'), 'other\n')
  const { calls, tool } = fixer()
  expect(preCommit(root, tool, env).ok).toBe(true)
  expect(calls.map(([name, , ...files]) => [name, ...files])).toEqual([
    ['lint', 'a.ts'],
    ['fmt', 'a.ts', 'b.md'],
  ])
  expect(git('show', ':a.ts')).toBe('a\n// lint\n// fmt\n')
  expect(readFileSync(join(root, 'other.ts'), 'utf8')).toBe('other\n')
})

it('stops at a file with changes outside the commit, and leaves it alone', () => {
  const { root, git } = repository({ 'a.ts': 'a\n' })
  writeFileSync(join(root, 'a.ts'), 'a\nmine\n')
  const { calls, tool } = fixer()
  expect(preCommit(root, tool, env)).toMatchObject({
    ok: false,
    text: expect.stringContaining('a.ts'),
  })
  expect(calls).toEqual([])
  expect(git('show', ':a.ts')).toBe('a\n')
})

it('stops at what lint cannot fix, with the rest fixed and staged', () => {
  const { root, git } = repository({ 'a.ts': 'a\n' })
  expect(preCommit(root, fixer(1).tool, env).ok).toBe(false)
  expect(git('show', ':a.ts')).toBe('a\n// lint\n// fmt\n')
})

it('runs nothing for a commit with nothing to format', () => {
  const { root } = repository({ 'c.png': 'c' })
  const { calls, tool } = fixer()
  expect(preCommit(root, tool, env).ok).toBe(true)
  expect(calls).toEqual([])
})
