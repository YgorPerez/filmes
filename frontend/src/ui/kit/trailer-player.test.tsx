// @vitest-environment jsdom
// The trailer in place (#636): nothing from YouTube before the tap.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { TrailerPlayer } from './trailer-player'

afterEach(cleanup)

const TRAILER = 'https://www.youtube.com/watch?v=hOrAsPtBr01'

const frame = () => document.querySelector('iframe')

describe('TrailerPlayer', () => {
  it('loads no iframe until the tap, then the nocookie embed of the film', () => {
    render(<TrailerPlayer trailer={TRAILER} title="As Horas Lentas" />)
    expect(frame()).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Abrir no YouTube' }),
    ).toHaveProperty('href', TRAILER)

    fireEvent.click(
      screen.getByRole('button', { name: 'Ver o trailer de As Horas Lentas' }),
    )

    const src = new URL(frame()?.src ?? '')
    expect(src.origin).toBe('https://www.youtube-nocookie.com')
    expect(src.pathname).toBe('/embed/hOrAsPtBr01')
    expect(src.searchParams.get('autoplay')).toBe('1')
    expect(frame()?.title).toBe('Trailer de As Horas Lentas')
  })

  it('closes by its button and by Esc, and the focus goes back to Ver o trailer', () => {
    render(<TrailerPlayer trailer={TRAILER} title="As Horas Lentas" />)
    const play = () =>
      screen.getByRole('button', { name: 'Ver o trailer de As Horas Lentas' })

    fireEvent.click(play())
    const close = screen.getByRole('button', {
      name: 'Fechar o trailer de As Horas Lentas',
    })
    expect(document.activeElement).toBe(close)
    fireEvent.click(close)
    expect(frame()).toBeNull()
    expect(document.activeElement).toBe(play())

    fireEvent.click(play())
    const escape = fireEvent.keyDown(
      screen.getByRole('button', { name: /Fechar o trailer/u }),
      { key: 'Escape' },
    )
    // Esc closes the trailer, never the sheet around it.
    expect(escape).toBe(false)
    expect(frame()).toBeNull()
    expect(document.activeElement).toBe(play())
  })

  it('other keys leave the trailer playing', () => {
    render(<TrailerPlayer trailer={TRAILER} title="As Horas Lentas" />)
    fireEvent.click(screen.getByRole('button', { name: /Ver o trailer/u }))
    fireEvent.keyDown(screen.getByRole('button', { name: /Fechar/u }), {
      key: 'Enter',
    })
    expect(frame()).not.toBeNull()
  })

  it('stays a link where no frame may load (MCP Apps) or the address is not a video', () => {
    render(
      <>
        <TrailerPlayer
          trailer={TRAILER}
          title="As Horas Lentas"
          inPlace={false}
        />
        <TrailerPlayer trailer="https://vimeo.com/123" title="Sal & Ferrugem" />
      </>,
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(
      screen
        .getAllByRole('link', { name: 'Abrir no YouTube' })
        .map((a) => a.getAttribute('href')),
    ).toEqual([TRAILER, 'https://vimeo.com/123'])
  })
})

describe('the address', () => {
  it('plays a YouTube watch link only', () => {
    const links = [
      'https://youtube.com/watch?v=a-b_c',
      'https://www.youtube.com/watch',
      'https://www.youtube.com/watch?v=x"y',
      'https://evil.example/watch?v=abc',
      'not a url',
    ]
    render(
      <>
        {links.map((link) => (
          <TrailerPlayer key={link} trailer={link} title={link} />
        ))}
      </>,
    )
    expect(
      screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Ver o trailer de https://youtube.com/watch?v=a-b_c'])
    expect(screen.getAllByRole('link')).toHaveLength(5)
  })
})
