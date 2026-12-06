// @vitest-environment happy-dom
// The preview of an Ajuste (#544): the two lists with the films that leave
// and enter, and "Salvar" or "Cancelar".
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { AdjustmentPreviewPanel } from './adjustment-preview'
import { ADJUSTMENT_PREVIEW as COPY } from './adjustment-preview.copy'
import { CAST_NONE, NO_CHANGE } from './adjustment-preview.fixture'

afterEach(cleanup)

const panel = (
  preview: Parameters<typeof AdjustmentPreviewPanel>[0]['preview'],
) => {
  const onSave = vi.fn<() => void>()
  const onCancel = vi.fn<() => void>()
  render(
    <AdjustmentPreviewPanel
      preview={preview}
      levelLabel="nada"
      onSave={onSave}
      onCancel={onCancel}
    />,
  )
  return { onSave, onCancel }
}

it('shows her top now and with the level, the film that leaves and the one that enters', () => {
  panel(CAST_NONE)
  expect(screen.getByRole('heading', { name: COPY.now })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Com nada' })).toBeTruthy()
  expect(screen.getByText(/Voo Noturno/u).textContent).toBe(
    '4. Voo Noturno (2014) · sai',
  )
  expect(screen.getByText(/A Casa das Marés/u).textContent).toBe(
    '5. A Casa das Marés (2014) · entra',
  )
})

it('says the top stays the same when nothing moves', () => {
  panel(NO_CHANGE)
  expect(screen.getByText(COPY.same)).toBeTruthy()
  expect(screen.queryByRole('heading', { name: COPY.now })).toBeNull()
})

it('says it is looking while the engine works, and still saves when it fails', async () => {
  panel('loading')
  expect(screen.getByRole('status').textContent).toBe(COPY.loading)
  cleanup()
  const { onSave } = panel(null)
  expect(screen.getByText(COPY.failed)).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: COPY.save }))
  expect(onSave).toHaveBeenCalledOnce()
})

it('cancels', async () => {
  const { onCancel, onSave } = panel(CAST_NONE)
  await userEvent.click(screen.getByRole('button', { name: COPY.cancel }))
  expect(onCancel).toHaveBeenCalledOnce()
  expect(onSave).not.toHaveBeenCalled()
})
