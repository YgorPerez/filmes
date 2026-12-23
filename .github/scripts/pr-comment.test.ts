import { expect, it } from 'vite-plus/test'
import { commentBody, MARKER } from './pr-comment.ts'
import type { Outcome } from './run-tests.ts'

const outcome: Outcome = {
  suite: 'stories',
  file: 'a.test.tsx',
  title: 'opens',
  project: null,
  line: null,
  error: 'boom',
  verdict: 'flaky',
}

it('joins what the jobs said and the verdict of each failing test', () => {
  const body = commentBody({
    parts: ['### Code size\n\n+3\n'],
    outcomes: [outcome],
    exists: false,
  })!
  expect(body.startsWith(MARKER)).toBe(true)
  expect(body).toContain('### Code size\n\n+3\n\n### Failing tests of stories')
  expect(body).toContain('`a.test.tsx` › opens')
})

it('writes no comment with nothing to say, and updates the one there', () => {
  const nothing = { parts: [''], outcomes: [] }
  expect(commentBody({ ...nothing, exists: false })).toBeNull()
  expect(commentBody({ ...nothing, exists: true })).toContain('no worse')
})
