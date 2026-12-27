import type JASSUB from 'jassub'
import { PADRAO } from '@filmes/finder/subtitle-appearance'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { restyle } from './styled-look'

vi.mock('./drawn-picture/drawn-cues', () => ({ redraw: async () => {} }))

afterEach(() => vi.restoreAllMocks())

it('a file whose styles could not be read is read again at the next look, and the log says why', async () => {
  const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const style = { FontSize: 20, Alignment: 2, MarginV: 10 }
  const getStyles = vi
    .fn<() => Promise<object[]>>()
    .mockRejectedValueOnce(new TypeError('a name of the file'))
    .mockResolvedValue([style])
  const styleOverride = vi.fn<(style: object) => Promise<void>>()
  const renderer = {
    ready: Promise.resolve(),
    renderer: {
      getStyles,
      getEvents: async () => [{ Style: 0, Text: 'Oi' }],
      styleOverride,
      setStyle: async () => {},
    },
  } as unknown as JASSUB
  const video = { videoHeight: 1080 } as HTMLVideoElement
  const look = () => restyle(renderer, video, 'PlayResY: 288', PADRAO)
  await look()
  expect(styleOverride).not.toHaveBeenCalled()
  expect(warn.mock.calls).toEqual([
    ['ASS subtitle look not drawn', 'type_error'],
  ])
  await look()
  await look()
  expect(styleOverride).toHaveBeenCalledTimes(2)
  expect(getStyles).toHaveBeenCalledTimes(2)
})
