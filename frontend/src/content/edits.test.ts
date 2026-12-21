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
