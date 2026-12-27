import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { onScreen } from '../src/ui/screens/screen.fixture'

/** Draws a page's piece at `path`, under a router, with no shell. */
export async function showScreen(path: string, page: ReactNode) {
  const { loaders, decorators } = onScreen(path, 'none')
  const loaded = await loaders[0]!()
  return render(decorators[0]!(() => page, { loaded }))
}
