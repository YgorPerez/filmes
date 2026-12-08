// @vitest-environment happy-dom
// The request on the Cartaz: the last acrescentar shows, the earlier ones
// fold (#1092).
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vite-plus/test'
import { ShelfLabel } from './session-marks'

afterEach(cleanup)

test('the last acrescentar shows, the earlier ones fold behind "pedido anterior"', () => {
  render(
    <ShelfLabel items={['Leve']} added={['chegou a Rosa', 'nada de terror']} />,
  )
  const fold = screen.getByText('pedido anterior').closest('details')
  expect(fold?.open).toBe(false)
  expect(fold?.textContent).toContain('+ chegou a Rosa')
  expect(fold?.textContent).not.toContain('+ nada de terror')
  expect(screen.getByText('+ nada de terror').closest('details')).toBeNull()
})

test('one acrescentar is no fold', () => {
  render(<ShelfLabel items={['Leve']} added={['nada de terror']} />)
  expect(screen.queryByText('pedido anterior')).toBeNull()
  expect(screen.getByText('+ nada de terror')).toBeTruthy()
})
