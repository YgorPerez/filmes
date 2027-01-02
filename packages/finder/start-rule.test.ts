import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { neededHeight, startsNow, type StartFile } from './start-rule.ts'

const golden: {
  needed: { name: string; picked?: number; limits?: number[]; needs: number }[]
  cases: {
    name: string
    files: StartFile[]
    needed: number
    left: number
    starts: number | null
  }[]
} = JSON.parse(
  readFileSync(new URL('./start-rule-golden.json', import.meta.url), 'utf8'),
)

for (const { name, picked, limits = [], needs } of golden.needed)
  void test(`the height a play needs: ${name}`, () =>
    assert.equal(neededHeight(picked, ...limits), needs))

for (const { name, files, needed, left, starts } of golden.cases)
  void test(`what starts now: ${name}`, () =>
    assert.equal(startsNow(files, needed, left) ?? null, starts))
