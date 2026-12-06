// @vitest-environment jsdom
// Share through the system share sheet (#655): the phone's menu when the
// browser has one, else the clipboard.
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { ShareButton } from './share-button'

const URL_ = 'https://cinema.example/participar?sessao=x&chave=y'
const TEXT = 'Vem escolher o filme de hoje:'

function stub(name: 'share' | 'clipboard', value: unknown) {
  Object.defineProperty(navigator, name, { value, configurable: true })
}

afterEach(() => {
  cleanup()
  stub('share', undefined)
  stub('clipboard', undefined)
})

const share = () => screen.getByRole('button', { name: 'Compartilhar' })

describe('ShareButton', () => {
  it('opens the system share sheet with the link when the browser has one', async () => {
    const sheet = vi.fn<(data: ShareData) => Promise<void>>(async () => {})
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    stub('share', sheet)
    stub('clipboard', { writeText })
    render(<ShareButton url={URL_} title="Filme de hoje" text={TEXT} />)

    await userEvent.click(share())

    expect(sheet).toHaveBeenCalledWith({
      title: 'Filme de hoje',
      text: TEXT,
      url: URL_,
    })
    expect(writeText).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('says nothing when the sheet is dismissed', async () => {
    stub(
      'share',
      vi.fn(async () => {
        throw new DOMException('cancelado', 'AbortError')
      }),
    )
    render(<ShareButton url={URL_} title="Filme de hoje" text={TEXT} />)
    await userEvent.click(share())
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('without a share sheet, puts the text and the link on the clipboard', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    stub('clipboard', { writeText })
    render(<ShareButton url={URL_} title="Filme de hoje" text={TEXT} />)

    await userEvent.click(share())

    expect(writeText).toHaveBeenCalledWith(`${TEXT} ${URL_}`)
    expect(screen.getByRole('status').textContent).toBe('Copiado')
  })

  it('copies when the page may not open the sheet', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    stub(
      'share',
      vi.fn(async () => {
        throw new DOMException('sem permissão', 'NotAllowedError')
      }),
    )
    stub('clipboard', { writeText })
    render(<ShareButton url={URL_} title="Filme de hoje" text={TEXT} />)
    await userEvent.click(share())
    expect(writeText).toHaveBeenCalledWith(`${TEXT} ${URL_}`)
  })

  it('when the clipboard refuses too, shows the link to select', async () => {
    stub('clipboard', {
      writeText: vi.fn<(text: string) => Promise<void>>(async () => {
        throw new Error('negado')
      }),
    })
    render(<ShareButton url={URL_} title="Filme de hoje" text={TEXT} />)

    await userEvent.click(share())

    expect(screen.getByRole('status').textContent).toBe(
      'Selecione o link abaixo para copiar.',
    )
    expect(
      screen.getByRole('textbox', { name: 'Compartilhar' }),
    ).toHaveProperty('value', URL_)
  })
})
