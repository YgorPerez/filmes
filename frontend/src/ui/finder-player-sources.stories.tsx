import type { Meta, StoryObj } from '@storybook/react-vite'
import { PanelFrame } from './finder-player-panel'
import { SourceList } from './finder-player-sources'
import { dark } from './ds/theme-decorators'

// Opções › Fonte (#2046): the sources by resolution, as the addons described them.

const idle = () => undefined

const source = {
  next: 2,
  sources: [1, 2, 3, 4],
  sourceDetails: [
    {
      next: 1,
      resolution: 1080,
      release: 'Interestelar.2014.1080p.BluRay.5.1.x264.DUAL-WWW.BLUDV.COM.mkv',
      codec: 'H.264',
      size: 2_995_739_771,
      audio: ['pt-BR', 'en'],
      channels: '5.1',
      seeds: 31,
      addons: ['torrentio'],
      site: 'Comando',
    },
    {
      next: 2,
      resolution: 2160,
      release:
        'Interstellar.2014.iMAX.UHD.2160p.REMUX.HDR10.DV.MULTi.DTS-HD.7.1.ATMOS.H265-KC',
      codec: 'HEVC',
      hdr: ['DV', 'HDR10'],
      size: 95_100_000_000,
      audio: ['en', 'ja', 'ru', 'pt-BR'],
      channels: '7.1',
      seeds: 24,
      addons: ['torrentio', 'mediafusion'],
      site: 'ThePirateBay',
    },
    {
      next: 3,
      resolution: 720,
      release: 'Interestelar (2014) BRrip IMAX Blu-Ray 720p 5.1 Ch Dublado',
      size: 1_621_350_000,
      audio: ['pt-BR'],
      channels: '5.1',
      seeds: 16,
      addons: ['torrentio'],
      site: 'Comando',
    },
    { next: 4 },
  ],
}

const meta = {
  title: 'Finder/Web player sources',
  component: SourceList,
  decorators: [
    dark,
    (Story: () => React.ReactNode) => (
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
        <PanelFrame title="Fonte" onClose={idle} onBack={idle}>
          <Story />
        </PanelFrame>
      </div>
    ),
  ],
  args: { source, choose: idle },
} satisfies Meta<typeof SourceList>

export default meta

export const Grouped: StoryObj<typeof meta> = {}

/** A source is loading: the list waits for it. */
export const Busy: StoryObj<typeof meta> = { args: { disabled: true } }
