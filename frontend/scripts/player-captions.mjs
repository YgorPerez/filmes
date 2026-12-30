import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { assTracks } from '../../packages/finder/ass-track.ts'
import { fileHash } from '../../packages/finder/subtitles.ts'
import { PADRAO } from '../../packages/finder/subtitle-appearance.ts'
import StyledSubtitles from '../src/ui/styled-subtitles.tsx'

export async function captions(video, container, url, failed) {
  await fileHash(url, fetch, (ends) => {
    const subtitle = assTracks(ends).find((track) => track.label === 'PT-BR')
    if (!subtitle) return
    const child = createElement(StyledSubtitles, {
      video,
      subtitle,
      delay: 0,
      appearance: PADRAO,
      room: { top: 0, bottom: 0 },
      failed,
    })
    createRoot(container).render(
      createElement(QueryClientProvider, { client: new QueryClient() }, child),
    )
  })
}
