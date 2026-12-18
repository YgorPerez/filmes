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
