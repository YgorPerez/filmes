import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editQueue, type Edit } from './edits.ts'

const edit: Edit = {
  person: 'bruno',
  id: '12345678-1234-1234-1234-123456789012',
  version: 'v1',
  film: 'tt9000403',
  input: { action: 'nota', rating: '7' },
}
await test('reconnection skips conflicts, stops on expiry and delivers unrelated changes once', async () => {
  const blocked = { ...edit, conflict: 'v2' }
  const next = { ...edit, id: 'next' }
  const another = { ...edit, id: 'another' }
  let rows: Edit[] = [blocked, next, another, { ...edit, person: 'vera' }]
  const queue = editQueue(
    async () => rows,
    async (updated) => {
      rows = updated
    },
  )
  const sent: string[] = []
  await queue.sync('bruno', async (row) => {
    sent.push(row.id)
    return { locked: true }
  })
  assert.deepEqual(sent, ['next'])
  const resume = () =>
    queue.sync('bruno', async (row) => {
      sent.push(row.id)
      return { to: '/' }
    })
  await Promise.all([resume(), resume()])
  assert.deepEqual(sent, ['next', 'next', 'another'])
  assert.deepEqual(await queue.pending('bruno'), [blocked])
  assert.equal((await queue.pending('vera')).length, 1)
})

await test('a lost reply survives restart, scoped to the reader, until explicit retry', async () => {
  let disk: Edit[] = []
  const open = () =>
    editQueue(
      async () => disk,
      async (rows) => {
        disk = rows
      },
    )
  await open().submit(edit, async () => {
    throw Error('offline')
  })
  assert.deepEqual(await open().pending('vera'), [])
  assert.deepEqual(await open().pending('bruno'), [edit])
  await open().retry(edit, async (sent) => {
    assert.deepEqual(sent, edit)
    return { to: '/filme/tt9000403' }
  })
  assert.deepEqual(await open().pending('bruno'), [])
})

await test('expiry retains the edit, a conflict needs confirmation and failed storage never sends', async () => {
  let disk: Edit[] = []
  const queue = editQueue(
    async () => disk,
    async (rows) => {
      disk = rows
    },
  )
  assert.deepEqual(await queue.submit(edit, async () => ({ locked: true })), {
    locked: true,
  })
  await queue.retry(edit, async () => ({ conflict: 'v2' }))
  assert.equal((await queue.pending('bruno'))[0]?.conflict, 'v2')
  let version = ''
  await queue.retry({ ...edit, conflict: 'v2' }, async (sent) => {
    version = sent.version
    return { to: '/' }
  })
  assert.equal(version, 'v2')
  let sent = false
  await assert.rejects(
    editQueue(
      async () => [],
      async () => {},
    ).submit(edit, async () => {
      sent = true
      return {}
    }),
  )
  assert.equal(sent, false)
})

await test('a refused destination retains the edit and a stale tab cannot confirm a newer conflict', async () => {
  let rows: Edit[] = []
  const queue = editQueue(
    async () => rows,
    async (next) => {
      rows = next
    },
  )
  await queue.submit(edit, async () => ({ to: '/filme/tt9000403?erro=pedido' }))
  assert.equal((await queue.pending(edit.person)).length, 1)
  await queue.retry(edit, async () => ({ conflict: 'v2', current: 'Nota 9' }))
  assert.equal(rows[0]?.current, 'Nota 9')
  await queue.retry(edit, async () => ({ to: '/' }))
  assert.equal(rows.length, 1)
})
