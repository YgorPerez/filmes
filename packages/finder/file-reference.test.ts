import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { fitByFile, fitByOpenedFile, subtitleId } from './file-reference.ts'
import type { FileReference } from './file-lines.ts'

const track = (...starts: number[]): FileReference => ({
  starts,
  whole: true,
  kind: 'text',
})
const id = 'a'.repeat(32)
const unsure = { answer: 'unsure', alignment: null, why: 'no clear fit' }

/** The server gives its answers in turn. */
function server(...answers: { status: number; body?: unknown }[]) {
  const asked: unknown[] = []
  return {
    asked,
    ask: async (question: unknown) => {
      asked.push(question)
      return answers[asked.length - 1]!
    },
  }
}

void test('a track that fits nothing leaves the question to the next one, and only times are sent', async () => {
  const alignment = { ratio: 1, offset: 800 }
  const { ask, asked } = server(
    { status: 200, body: unsure },
    { status: 200, body: { answer: 'fitted', alignment } },
  )
  const found = await fitByFile([track(1), track(2), track(3)], id, ask)
  assert.deepEqual(found.fit, alignment)
  assert.deepEqual(asked, [
    { subtitle: id, reference: { starts: [1], whole: true } },
    { subtitle: id, reference: { starts: [2], whole: true } },
  ])
})

void test('an older server, or one that does not know the lines, is asked once', async () => {
  for (const answer of [
    { status: 400 },
    { status: 200, body: { ...unsure, why: 'no lines' } },
  ]) {
    const { ask, asked } = server(answer)
    const found = await fitByFile([track(1), track(2)], id, ask)
    assert.equal(found.fit, undefined)
    assert.equal(asked.length, 1)
  }
})

void test('the id is in the address the subtitle plays from', () => {
  assert.equal(subtitleId(`/api/legendas/${id}.vtt`), id)
  assert.equal(subtitleId(`/api/legendas/${id}.vtt?desde=30`), id)
  assert.equal(subtitleId('/api/legendas/other.vtt'), undefined)
})

void test('a page that cannot read the file asks by its name, and gets how the lines move', async () => {
  const fileLines = 'e'.repeat(32)
  const alignment = { ratio: 1.04, offset: -3000 }
  const { ask, asked } = server(
    {
      status: 200,
      body: { answer: 'fitted', url: '/api/legendas/moved.vtt', alignment },
    },
    { status: 200, body: { answer: 'right' } },
    { status: 200, body: { answer: 'unsure', why: 'no fit' } },
    { status: 400 },
  )
  const next = () => fitByOpenedFile(fileLines, id, ask)
  assert.deepEqual(await next(), { fit: alignment, right: false })
  assert.deepEqual(await next(), { fit: { ratio: 1, offset: 0 }, right: true })
  assert.deepEqual(await next(), { why: 'no fit' })
  assert.deepEqual(await next(), { why: 'http 400' })
  assert.deepEqual(asked[0], { subtitle: id, fileLines })
})

void test('a file the server could not read now is worth asking again', async () => {
  const { ask } = server({
    status: 200,
    body: { answer: 'unsure', why: 'unread' },
  })
  await assert.rejects(fitByOpenedFile('e'.repeat(32), id, ask), {
    name: 'UnreadError',
  })
})

void test('asked again at a moment, the question says which', async () => {
  const fileLines = 'e'.repeat(32)
  const right = { status: 200, body: { answer: 'right' } }
  const { ask, asked } = server(right, right)
  await fitByFile([track(1)], id, ask, 90_000)
  await fitByOpenedFile(fileLines, id, ask, 90_000)
  assert.deepEqual(asked, [
    { subtitle: id, reference: { starts: [1], whole: true }, from: 90_000 },
    { subtitle: id, fileLines, from: 90_000 },
  ])
})
