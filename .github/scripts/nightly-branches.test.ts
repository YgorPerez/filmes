import { expect, test } from 'vite-plus/test'
import { greenAfter, toTest } from './nightly-branches.ts'

const job = (branch: string, name: string, conclusion: string | null) => ({
  name: `suite (${branch}) / ${name}`,
  conclusion,
})

test('a branch that did not move since its last green night is left out', () => {
  const heads = { master: 'b', 'spec/1-one': 'c', 'spec/2-two': 'd' }
  expect(toTest(heads, { master: 'a', 'spec/1-one': 'c' })).toEqual([
    'master',
    'spec/2-two',
  ])
  expect(toTest(heads, {})).toEqual(Object.keys(heads))
  expect(toTest(heads, heads)).toEqual([])
})

test('a red branch runs again the next night, and the green ones do not', () => {
  const heads = { master: 'a', 'spec/1': 'b', 'spec/12': 'c', 'spec/3': 'd' }
  const green = greenAfter(
    heads,
    ['master', 'spec/1', 'spec/12'],
    [
      job('master', 'e2e 1/3', 'success'),
      job('master', 'auto-fix', 'skipped'),
      job('spec/1', 'e2e 1/3', 'success'),
      job('spec/1', 'check-app', 'failure'),
      job('spec/12', 'build', 'success'),
    ],
  )
  expect(green).toEqual({ master: 'a', 'spec/12': 'c', 'spec/3': 'd' })
})

test('a branch whose run was cancelled, or never started, is not green', () => {
  const heads = { master: 'a', 'spec/1': 'b' }
  expect(
    greenAfter(
      heads,
      ['master', 'spec/1'],
      [job('master', 'plan', 'cancelled')],
    ),
  ).toEqual({})
  expect(
    greenAfter(heads, ['master'], [job('master', 'auto-fix', 'skipped')]),
  ).toEqual({ 'spec/1': 'b' })
})
