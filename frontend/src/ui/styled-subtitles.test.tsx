// @vitest-environment happy-dom
// An ASS inside the file that the network failed to read is read again (#6014).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { PADRAO } from '@filmes/finder/subtitle-appearance'
import StyledSubtitles from './styled-subtitles'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** Shows a track whose reads end as `next` says, each with its second. */
function show(next: () => string | undefined) {
  vi.useFakeTimers()
  const reads: number[] = []
  const failed =
    vi.fn<(reason: string, track: object, never: boolean) => void>()
  const video = document.createElement('video')
  const start = performance.now()
  const subtitle = {
    url: 'ass:3:hash',
    language: 'pt',
    embedded: {
      read: () => {
        reads.push(Math.round((performance.now() - start) / 1000))
        const reason = next()
        if (reason) return Promise.reject(new Error(reason))
        return Promise.resolve({
          script: 'Dialogue: 0,0:00:00.00,1:00:00.00,Default,,0,0,0,,Enfim',
          fonts: [],
        })
      },
    },
  }
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <StyledSubtitles
        video={video}
        subtitle={subtitle}
        delay={0}
        appearance={PADRAO}
        room={{ top: 0, bottom: 0, covered: false }}
        failed={failed}
      />
    </QueryClientProvider>,
  )
  const pass = (seconds: number) =>
    act(() => vi.advanceTimersByTimeAsync(seconds * 1000))
  const seek = (at: number) =>
    act(async () => {
      video.currentTime = at
      video.dispatchEvent(new Event('seeked'))
    })
  return { reads, failed, container, pass, seek, subtitle }
}

it('waits longer before each try, over the pieces of the film too, tells it once, and shows it when it comes', async () => {
  let broken = true
  const { reads, failed, container, pass, seek, subtitle } = show(() =>
    broken ? 'ass_range' : undefined,
  )
  await pass(7)
  expect(reads).toEqual([0, 2, 6])
  // Another 15 s of film is another read: it does not start the waits over.
  await seek(16)
  await pass(24)
  expect(reads).toEqual([0, 2, 6, 14, 30])
  expect(failed.mock.calls).toEqual([['ass_range', subtitle, true]])
  broken = false
  await pass(40)
  expect(reads).toHaveLength(6)
  expect(container.textContent).toContain('Enfim')
})

it('a file whose ASS is broken is read once', async () => {
  const { reads, failed, pass, subtitle } = show(() => 'ass_index')
  await pass(60)
  expect(reads).toEqual([0])
  expect(failed.mock.calls).toEqual([['ass_index', subtitle, true]])
})
