// @vitest-environment happy-dom
import { expect, test, vi } from 'vite-plus/test'
import { ownerQuery } from './owner'
import { discardEdit, pendingEdits, retryEdit } from './edits'

test('a stale page cannot show, replace or discard a previous author’s conflict', async () => {
  const key = 'finder.edits.v1.one'
  localStorage.setItem(
    key,
    JSON.stringify({
      id: 'one',
      person: 'ana',
      conflict: 'stamp',
      current: '7',
    }),
  )
  const ana = {
    person: 'ana',
    name: 'Ana',
    admin: false,
    email: 'ana@example.test',
  }
  const session = vi.spyOn(ownerQuery, 'queryFn').mockResolvedValue(ana)
  try {
    const [choice] = (await pendingEdits('ana'))!
    expect(choice?.current).toBe('7')
    await discardEdit('ana', 'one', 'older-stamp')
    expect(localStorage.getItem(key)).toBeTruthy()
    session.mockResolvedValue({ ...ana, person: 'bruno' })
    expect(await pendingEdits('ana')).toBeNull()
    await expect(retryEdit(choice!)).rejects.toThrow('Author required')
    await expect(discardEdit('ana')).rejects.toThrow('Author required')
    session.mockResolvedValue(ana)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await pendingEdits('ana')).toBeNull()
    await expect(discardEdit('ana', 'one')).rejects.toThrow('Author required')
    expect(localStorage.getItem(key)).toBeTruthy()
  } finally {
    vi.restoreAllMocks()
    localStorage.removeItem(key)
  }
})

test('offline choices stay local to the displayed author and exclude conflicts', async () => {
  const keys = ['mine', 'conflict', 'other'].map(
    (id) => 'finder.edits.v1.' + id,
  )
  const rows = [
    { person: 'ana', id: 'mine' },
    { person: 'ana', id: 'conflict', conflict: 'stamp', current: '7' },
    { person: 'bruno', id: 'other' },
  ]
  keys.forEach((key, index) =>
    localStorage.setItem(key, JSON.stringify(rows[index])),
  )
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    const choices = await pendingEdits('ana')
    expect(choices).toEqual([rows[0]])
    expect(await retryEdit(choices![0]!)).toEqual({ pending: true })
    await expect(discardEdit('ana')).rejects.toThrow('Author required')
    await discardEdit('ana', 'mine')
    expect(await pendingEdits('ana')).toBeNull()
    expect(await pendingEdits('bruno')).toEqual([rows[2]])
    expect(localStorage.getItem(keys[1]!)).toBeTruthy()
  } finally {
    vi.restoreAllMocks()
    keys.forEach((key) => localStorage.removeItem(key))
  }
})

test('a discard holds while the connection is still coming up (#3129)', async () => {
  const keys = ['mine', 'conflict'].map((id) => 'finder.edits.v1.' + id)
  const rows = [
    { person: 'ana', id: 'mine' },
    { person: 'ana', id: 'conflict', conflict: 'stamp', current: '7' },
  ]
  keys.forEach((key, index) =>
    localStorage.setItem(key, JSON.stringify(rows[index])),
  )
  // The browser says online, and the first requests still fail.
  vi.spyOn(ownerQuery, 'queryFn').mockRejectedValue(new Error('offline'))
  try {
    await discardEdit('ana', 'mine')
    expect(localStorage.getItem(keys[0]!)).toBeNull()
    await expect(discardEdit('ana', 'conflict', 'stamp')).rejects.toThrow(
      'Author required',
    )
    expect(localStorage.getItem(keys[1]!)).toBeTruthy()
  } finally {
    vi.restoreAllMocks()
    keys.forEach((key) => localStorage.removeItem(key))
  }
})
