import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { importPath } from './chunk-order.ts'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'

function withTempDir(run: (dir: string) => void) {
  run(tempFolder('chunk-order-test'))
}

describe('importPath', () => {
  const chunks = (dir: string, words: string) => {
    writeFileSync(
      join(dir, 'loading-aaaaaaaa.js'),
      'import{a}from"./words-bbbbbbbb.js";',
    )
    writeFileSync(join(dir, 'words-bbbbbbbb.js'), words)
    writeFileSync(join(dir, 'player-cccccccc.js'), 'export const b=1;')
  }

  it('names the chunks between two that import each other', () => {
    withTempDir((dir) => {
      chunks(dir, 'import{b}from"./player-cccccccc.js";')
      expect(importPath(dir, 'loading', 'player')).toEqual([
        'loading',
        'words',
        'player',
      ])
    })
  })

  it('ignores a chunk that is only loaded later', () => {
    withTempDir((dir) => {
      chunks(dir, 'const b=()=>import("./player-cccccccc.js");')
      expect(importPath(dir, 'loading', 'player')).toBeUndefined()
    })
  })
})
