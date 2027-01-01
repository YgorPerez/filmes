import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import { parsedOnce, readingOnce } from '../../src/data/read-once.ts'

/** Reads `texts` one after the other at one path; says which ones it parsed. */
const reading = (texts: readonly string[]) => {
  const parsed: string[] = []
  const read = Effect.forEach(texts, (text) =>
    parsedOnce(
      'list.json',
      text,
      Effect.sync(() => {
        parsed.push(text)
        return JSON.parse(text) as unknown
      }),
    ),
  )
  return { parsed, read }
}

test('a run parses a document again only when its text changed', async () => {
  const { parsed, read } = reading(['[1]', '[1]', '[2]', '[2]', '[1]'])
  expect(await Effect.runPromise(readingOnce(read))).toEqual([
    [1],
    [1],
    [2],
    [2],
    [1],
  ])
  expect(parsed).toEqual(['[1]', '[2]', '[1]'])
})

test('nothing is kept outside a run, nor from one run to the next', async () => {
  const { parsed, read } = reading(['[1]', '[1]'])
  await Effect.runPromise(read)
  expect(parsed).toHaveLength(2)
  const run = readingOnce(read)
  await Effect.runPromise(run)
  await Effect.runPromise(run)
  expect(parsed).toHaveLength(4)
})
