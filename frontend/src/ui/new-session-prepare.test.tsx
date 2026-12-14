// @vitest-environment happy-dom
// Pedir filme's Resumo prepares the Recomendação as it opens (#1583): the
// form goes to the server each time the Resumo opens, and on no other step.
import '#/ui/mutation.fixture'
import { cleanup, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { NewSession } from './new-session'
import { DRAFT, goTo, OPTIONS, showDraft } from './new-session.fixture'
import { PREPARE_PATH } from './request-steps'

const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
  async () => new Response(null, { status: 204 }),
)

beforeEach(() => {
  fetched.mockClear()
  vi.stubGlobal('fetch', fetched)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The forms the page sent to be prepared. */
const prepared = () =>
  (fetched.mock.calls as unknown as [string, RequestInit][])
    .filter(([url]) => url === PREPARE_PATH)
    .map(([, init]) => init)

describe('the Resumo prepares the Recomendação (#1583)', () => {
  it('posts the form as the Resumo opens', () => {
    showDraft(DRAFT, undefined, 'resumo')

    const [sent, ...more] = prepared()
    expect(more).toEqual([])
    expect(sent?.method).toBe('POST')
    expect((sent?.body as FormData | undefined)?.getAll('presentes')).toEqual([
      'iara',
    ])
  })

  it('posts nothing on a step', () => {
    render(createElement(NewSession, { options: OPTIONS }))

    expect(prepared()).toEqual([])
  })

  it('asks again each time she comes back to the Resumo', async () => {
    showDraft(DRAFT, undefined, 'resumo')
    const user = userEvent.setup({ delay: null })

    await goTo(user, 'tempo')
    await goTo(user, 'resumo')

    expect(prepared()).toHaveLength(2)
  })
})
