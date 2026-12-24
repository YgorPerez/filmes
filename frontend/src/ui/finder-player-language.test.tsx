// @vitest-environment happy-dom
import type { usePlayer } from '@filmes/finder/web-player'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import type { EmbeddedAudio } from './embedded-audio'
import {
  LanguageInVoice,
  LanguageLine,
  useLanguageWay,
} from './finder-player-language'

type Controls = Parameters<typeof useLanguageWay>[0]

const embedded = {
  tracks: [],
  playing: undefined,
  switching: undefined,
  choose: vi.fn<(track: number) => void>(),
} as unknown as EmbeddedAudio

const inApp = {
  language: 'de',
  converter: false,
  href: 'intent://play/tt9000101#Intent;end',
  label: 'Abrir no Finder',
  continueInApp: (plain: string) => Promise.resolve(plain),
}

const elsewhere = {
  language: 'de',
  converter: false,
  extension: undefined,
  motor: undefined,
}

/** The line, and the Voz panel beside it, over what `usePlayer` says. */
function Player(
  props: Partial<Omit<ReturnType<typeof usePlayer>, 'languageLine'>>,
) {
  const [seen, see] = useState<{ left?: string; closed?: boolean }>({})
  const player = {
    languageLine: {
      ...seen,
      leave: (left: string) => see((now) => ({ ...now, left })),
      close: () => see({ closed: true }),
    },
    ...props,
  } as Controls
  const way = useLanguageWay(player, embedded)
  return (
    <QueryClientProvider client={new QueryClient()}>
      <LanguageLine way={way} seen={player.languageLine} under />
      <div data-testid="voice">
        <LanguageInVoice way={way} player={player} />
      </div>
    </QueryClientProvider>
  )
}

const line = () =>
  screen.queryByRole('button', { name: 'Fechar aviso' })?.parentElement ?? null
const voice = () => screen.getByTestId('voice')
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('says in one line that German does not play here, leaves after 8 s, and stays in Voz (#3186)', async () => {
  render(<Player preferredInApp={inApp} languageElsewhere={elsewhere} />)
  expect(line()?.textContent).toBe('Alemão não toca aqui.Abrir no app')
  await wait(7_900)
  expect(line()).not.toBeNull()
  await wait(200)
  expect(line()).toBeNull()
  expect(voice().textContent).toContain(
    'O áudio em alemão não abre neste navegador.',
  )
  expect(voice().textContent).toContain('Continuar em alemão no app')
})

it('stays while it has the focus, and leaves 8 s after losing it', async () => {
  render(<Player preferredInApp={inApp} languageElsewhere={elsewhere} />)
  const open = screen.getByRole('link', { name: 'Abrir no app' })
  act(() => open.focus())
  await wait(60_000)
  expect(line()).not.toBeNull()
  act(() => open.blur())
  await wait(7_900)
  expect(line()).not.toBeNull()
  await wait(200)
  expect(line()).toBeNull()
})

it('goes on × and does not come back for the next thing to say, which Voz still has', async () => {
  const motor = { ...elsewhere, motor: '/motor.msi' }
  const { rerender } = render(<Player languageElsewhere={motor} />)
  fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
  expect(line()).toBeNull()
  expect(voice().textContent).toContain('Instalar o Motor')
  const accept = vi.fn<() => void>()
  rerender(
    <Player
      languageElsewhere={motor}
      languageOffer={{
        language: 'de',
        status: 'ready',
        accept,
        decline: () => {},
        close: () => {},
      }}
    />,
  )
  expect(line()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Trocar para alemão' }))
  expect(accept).toHaveBeenCalledOnce()
})

it('comes back when a source that plays here is found, before the Motor', async () => {
  const motor = { ...elsewhere, motor: '/motor.msi' }
  const { rerender } = render(<Player languageElsewhere={motor} />)
  await wait(8_100)
  expect(line()).toBeNull()
  rerender(
    <Player
      languageElsewhere={motor}
      languageOffer={{
        language: 'de',
        status: 'ready',
        accept: () => {},
        decline: () => {},
        close: () => {},
      }}
    />,
  )
  expect(line()?.textContent).toBe('Alemão já toca aqui.Trocar')
})
