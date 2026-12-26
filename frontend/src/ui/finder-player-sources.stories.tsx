import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PanelFrame } from './finder-player-panel'
import { SourceList } from './finder-player-sources'
import type { ListedSources } from '@filmes/finder/source-details'
import { dark } from './ds/theme-decorators'

// Qualidade › Ver todas as fontes (#2046, #3645, #3652): the sources by resolution, each a card of two lines.

const idle = () => undefined

const source = {
  next: 2,
  sources: [1, 2, 3, 4, 5, 6, 7],
  originalAudio: ['en'],
  sourceDetails: [
    {
      next: 1,
      resolution: 1080,
      release:
        'A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.5.1.x264.DUAL-WWW.CINEFAROL.EXAMPLE.mkv',
      codec: 'H.264',
      size: 2_995_739_771,
      audio: ['pt-BR', 'en'],
      channels: '5.1',
      addons: ['torrentio'],
    },
    {
      next: 2,
      resolution: 2160,
      release:
        'Night.of.the.Living.Dead.1968.iMAX.UHD.2160p.REMUX.HDR10.DV.MULTi.DTS-HD.7.1.ATMOS.H265-LUA',
      codec: 'HEVC',
      hdr: ['DV', 'HDR10'],
      size: 95_100_000_000,
      audio: ['en', 'ja', 'ru', 'pt-BR'],
      channels: '7.1',
      addons: ['torrentio', 'mediafusion'],
    },
    {
      next: 3,
      resolution: 720,
      release:
        'A Noite dos Mortos Vivos (1968) BRrip IMAX Blu-Ray 720p 5.1 Ch Dublado',
      size: 1_621_350_000,
      audio: ['pt-BR'],
      channels: '5.1',
      addons: ['torrentio'],
    },
    {
      next: 4,
      resolution: 1080,
      size: 1_932_735_283,
      audio: ['en'],
      ambiguousAudio: true,
      assumedAudio: true,
      channels: '2.0',
    },
    {
      next: 5,
      resolution: 1080,
      size: 4_509_715_660,
      audio: ['de', 'es-419', 'es', 'fr', 'en', 'it'],
      channels: '5.1',
    },
    { next: 6 },
    // Its listing names no language, on a title that is not in English.
    {
      next: 7,
      resolution: 2160,
      size: 6_227_702_579,
      audio: [],
      channels: '5.1',
    },
  ],
} satisfies ListedSources

const meta = {
  title: 'Finder/Web player sources',
  component: SourceList,
  decorators: [
    (Story: () => React.ReactNode) => (
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
        <PanelFrame title="Fonte" onClose={idle} onBack={idle}>
          <Story />
        </PanelFrame>
      </div>
    ),
    dark,
  ],
  parameters: { axe: true },
  args: { source, languages: ['pt-BR', 'en'], choose: idle },
} satisfies Meta<typeof SourceList>

export default meta

export const Grouped: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    // On a phone the panel is a sheet over the page, outside the canvas.
    const page = within(canvasElement.ownerDocument.body)
    const list = page.getByRole('dialog', { name: 'Fonte' })
    const cards = within(list).getAllByRole('radio')
    // One stop each, in words.
    await expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      '4K, Dolby Vision, 88,6 GB, áudio em português, inglês, japonês e mais 1, dublado, 7.1, em reprodução',
      '4K, 5,8 GB, 5.1',
      '1080p, 2,8 GB, áudio em português e inglês, dublado, 5.1, recomendada',
      '1080p, 1,8 GB, talvez áudio em inglês, estéreo',
      '1080p, 4,2 GB, áudio em inglês, alemão, espanhol latino e mais 3, 5.1',
      '720p, 1,5 GB, áudio em português, dublado, 5.1',
      'Fonte 6',
    ])
    await expect(cards[0]).toBeChecked()
    // The rest is in Detalhes.
    await expect(list).toHaveTextContent('EN?')
    await expect(list).not.toHaveTextContent(
      /HEVC|H\.264|Torrentio|CINEFAROL|Fonte [1-5]/,
    )
  },
}

/** A source is loading: the list waits for it. */
export const Busy: StoryObj<typeof meta> = { args: { disabled: true } }
