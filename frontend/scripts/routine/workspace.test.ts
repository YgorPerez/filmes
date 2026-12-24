import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { changeProblems, leaks } from './gate.ts'
import { Workspace } from './workspace.ts'

async function clone() {
  const checkout = join(tempFolder('clone'), 'repo')
  mkdirSync(checkout)
  const workspace = new Workspace(checkout, async () => 'token')
  await workspace.git('init', '-q')
  const commit = async (files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(checkout, name), text)
    await workspace.git('add', '-A')
    const tree = await workspace.git('write-tree')
    return workspace.git(
      '-c',
      'user.name=a',
      '-c',
      'user.email=a@example.org',
      'commit-tree',
      tree,
      '-m',
      'x',
    )
  }
  return { commit, workspace }
}

test('a change is read whole: what git calls binary, and a line that looks like a header', async () => {
  const { commit, workspace } = await clone()
  const base = await commit({ 'a.ts': 'one\n', 'b.ts': 'one\n' })
  const fix = await commit({
    'a.ts': 'one\n++ Maria Souza\n',
    'b.ts': 'one\0\nMaria Souza\n',
  })
  const changes = await workspace.changes(base, fix)
  expect(changes.map(({ added }) => added)).toEqual([
    '++ Maria Souza',
    'one\0\nMaria Souza',
  ])
  const secrets = { phrases: ['Maria Souza'], words: [] }
  expect(changes.map(({ added }) => leaks(added, secrets))).toEqual([
    true,
    true,
  ])
  const inside = changes.map((one) => ({
    ...one,
    path: `packages/engine/src/${one.path}`,
  }))
  expect(changeProblems(inside).join()).toContain('b.ts has bytes')
})

test('a word the repository has is no secret', async () => {
  const { commit, workspace } = await clone()
  const base = await commit({ 'a.ts': 'const Player = 1\n' })
  await commit({ 'a.ts': 'souza\n' })
  expect(
    await workspace.alreadySays(['player', 'play', 'souza', '-e'], base),
  ).toEqual(['player'])
  expect(await workspace.alreadySays(['souza'], base)).toEqual([])
})
