// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { FilmPlayer } from './film-watch'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('names the failed episode and links to playback settings when no source matches', async () => {
  const resolve = vi.fn<() => Promise<Response>>(async () =>
    Response.json({ error: 'no_source' }, { status: 404 }),
  )
  vi.stubGlobal('fetch', resolve)
  render(
    <FilmPlayer
      household="home"
      person="bruno"
      film="tt9050701"
      details={{ title: 'Vila Serena' }}
      episode={{ episodeId: 'tt9050713', season: 2, episode: 1, code: 'T2E1' }}
      position={0}
      profile={{
        preferredAudioLanguage: 'pt-BR',
        fallbackAudioLanguage: 'en',
        subtitleLanguage: 'pt-BR',
        subtitleFallbacks: [],
        autoplay: true,
        autoSkip: false,
        maxResolution: 720,
        subtitlesOnlyWhenAudioDiffers: true,
        subtitleSize: 'medium',
        subtitleStyle: 'white',
        subtitleAutosync: true,
        subtitleEdge: 'outline',
        subtitleBackground: 0,
        subtitleFont: 'sans',
        subtitlePosition: 'bottom',
      }}
    />,
  )
  expect((await screen.findByRole('alert')).textContent).toContain('T2E1')
  expect(
    screen
      .getByRole('link', { name: 'Você › Reprodução' })
      .getAttribute('href'),
  ).toBe('/reproducao')
  expect(resolve).toHaveBeenCalledTimes(1)
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Tentar novamente' }))
  expect(resolve).toHaveBeenCalledTimes(2)
})

const film = {
  household: 'home',
  person: 'bruno',
  film: 'tt9000101',
  details: { title: 'O Irlandês' },
  position: 0,
  profile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 720,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
} as const

it.each([
  [
    'a throttled addon',
    async () => Response.json({ error: 'addon_throttled' }, { status: 502 }),
    'As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto.',
    'Detalhes: addon_throttled · HTTP 502',
  ],
  [
    'a gateway page',
    async () => new Response('<html>Bad Gateway</html>', { status: 504 }),
    'O servidor do Finder está fora do ar. Tente de novo em alguns minutos.',
    'Detalhes: gateway_error · HTTP 504',
  ],
  [
    'a request that never reached the server',
    async (): Promise<Response> => {
      throw new TypeError('Failed to fetch')
    },
    'A conexão com o Finder caiu. Tente novamente.',
    'Detalhes: network_error',
  ],
])(
  'says the cause and its code for %s',
  async (_, answer, message, details) => {
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>(answer))
    render(<FilmPlayer {...film} />)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Assistir filme' }))
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(screen.getByText(details)).toBeTruthy()
  },
)
