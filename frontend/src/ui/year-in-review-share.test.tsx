// @vitest-environment jsdom
// The Retrospectiva's image to share (#628): "Compartilhar" hands the PNG
// to the share sheet where the browser shares files, saves it elsewhere,
// says nothing when she dismisses the sheet, and says the image did not
// come when the server or the network failed.
import '#/ui/mutation.fixture'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { YearInReviewShare } from './year-in-review-share'

const HREF = '/u/bruno/retrospectiva/2025/imagem.png?formato=story'

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(navigator, 'canShare')
  Reflect.deleteProperty(navigator, 'share')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const png = () =>
  new Response(new Blob([new Uint8Array([0x89, 0x50])]), {
    headers: { 'Content-Type': 'image/png' },
  })

/** The page, with the share button clicked; the status line after it. */
const share = async () => {
  render(
    <YearInReviewShare
      href={HREF}
      fileName="retrospectiva-2025-bruno.png"
      title="Retrospectiva de 2025 de Bruno"
    />,
  )
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Compartilhar' }))
  return screen.getByRole('status')
}

type Share = (data: ShareData) => Promise<void>

/** A browser that shares files, as a phone's does. */
const withShare = (share: Share) => {
  const sheet = vi.fn<Share>(share)
  Object.defineProperty(navigator, 'canShare', {
    value: () => true,
    configurable: true,
  })
  Object.defineProperty(navigator, 'share', {
    value: sheet,
    configurable: true,
  })
  return sheet
}

const failed =
  'Não deu para compartilhar a imagem. Tente de novo ou baixe a imagem.'

it('keeps "Baixar imagem" a plain link to the image', () => {
  render(<YearInReviewShare href={HREF} fileName="r.png" title="R" />)
  const link = screen.getByRole('link', { name: 'Baixar imagem' })
  expect(link.getAttribute('href')).toBe(HREF)
  expect(link.getAttribute('download')).toBe('r.png')
})

it('shares the PNG itself where the browser shares files', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => png()),
  )
  const sheet = withShare(async () => {})
  const status = await share()
  expect(fetch).toHaveBeenCalledWith(HREF)
  const [data] = sheet.mock.calls[0] as [ShareData]
  expect(data.title).toBe('Retrospectiva de 2025 de Bruno')
  expect(data.files?.[0]?.name).toBe('retrospectiva-2025-bruno.png')
  expect(data.files?.[0]?.type).toBe('image/png')
  expect(status.textContent).toBe('')
})

it('says nothing when she dismisses the sheet', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => png()),
  )
  withShare(async () => {
    throw new DOMException('dismissed', 'AbortError')
  })
  expect((await share()).textContent).toBe('')
})

it('saves the image where the browser cannot share it', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => png()),
  )
  withShare(async () => {
    throw new DOMException('no', 'NotAllowedError')
  })
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  const revoke = vi.fn<(url: string) => void>()
  URL.createObjectURL = vi.fn<(file: Blob) => string>(() => 'blob:image')
  URL.revokeObjectURL = revoke
  expect((await share()).textContent).toBe('')
  expect(click).toHaveBeenCalledTimes(1)
  expect(revoke).toHaveBeenCalledWith('blob:image')
})

it('says the image did not come when the server failed', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 503 })),
  )
  expect((await share()).textContent).toBe(failed)
})

it('says the image did not come without the network', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline')
    }),
  )
  expect((await share()).textContent).toBe(failed)
})
