// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { openStorage } from './open-storage'
import { useProfileFollow } from './profile-follow'
import { storedDraft, subscribeDraft } from './rating-draft'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

function Page() {
  useProfileFollow('vera')
  return null
}

it('changes nothing when another tab does, or the two would never stop', () => {
  const kept = new Map<string, string>()
  /** What the other tabs hear: a write that changes the value. */
  const told = vi.fn<(key: string) => void>()
  const store = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem(key: string, value: string) {
      if (kept.get(key) !== value) told(key)
      kept.set(key, value)
    },
    removeItem(key: string) {
      if (kept.delete(key)) told(key)
    },
  }
  vi.spyOn(window, 'localStorage', 'get').mockReturnValue(
    store as unknown as Storage,
  )
  render(<Page />)
  const draft = vi.fn<() => void>(() => void storedDraft('vera'))
  const stop = subscribeDraft(draft)
  expect(told).toHaveBeenCalledWith('finder.profile')
  told.mockClear()

  window.dispatchEvent(new StorageEvent('storage', { key: 'finder.profile' }))
  stop()
  expect(draft).toHaveBeenCalledOnce()
  expect(told).not.toHaveBeenCalled()
})

it('is null where the browser blocks it, also after it worked', () => {
  expect(openStorage()).toBe(localStorage)
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('', 'SecurityError')
  })
  expect(openStorage()).toBeNull()
})
