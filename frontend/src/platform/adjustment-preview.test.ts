import { makeEngine } from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { adjustmentPreview } from './adjustment-preview'

describe('adjustmentPreview', () => {
  it('gives her two lists, the films that leave marked', async () => {
    const engine = makeEngine(useFixture().vars)
    try {
      const preview = await adjustmentPreview(
        engine.run,
        'bruno',
        'cast',
        'none',
      )
      expect(preview?.from).toBe('normal')
      expect(preview?.now).toHaveLength(10)
      expect(preview?.after).toHaveLength(10)
    } finally {
      await engine.dispose()
    }
  })

  it('is null, and logged, when the engine refuses', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const engine = makeEngine(useFixture().vars)
    try {
      expect(
        await adjustmentPreview(engine.run, 'ninguém', 'cast', 'none'),
      ).toBeNull()
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('unknown_person'),
      )
    } finally {
      error.mockRestore()
      await engine.dispose()
    }
  })
})
