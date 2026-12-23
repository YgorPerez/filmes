import type { Meta, StoryObj } from '@storybook/react-vite'
import type { KeptReport } from '@filmes/engine'
import type { EvaluationPanel, ReplayJob } from '#/platform/operations'
import { FailureReportScreen } from '../failure-report-screen'
import { FailureReportsSection, FlagsQueue, Operations } from '../operations'
import { PlaybackSection } from '../operations-playback'
import { ModerationStatus } from '../profile'
import { onScreen } from './screen.fixture'

// `/operacoes`, Operações, which only an admin opens: the push of
// filmes-dados up to date, the console with the schema, the evaluation and
// the replay idle, no Denúncia waiting, the Casas the player may serve and one
// play that failed, whose own page is the other story.

const EVALUATION: EvaluationPanel = {
  folder: 'ready',
  job: { state: 'idle' },
  report: null,
  previous: null,
}
const REPLAY: ReplayJob = { state: 'idle' }
const FAILED: KeptReport = {
  id: 12,
  at: '2026-11-20T23:41:00Z',
  account: 'Bruno',
  title: { title: 'Cidade de Vidro', year: 2012 },
  report: {
    client: 'site',
    operation: 'playback',
    code: 'media_error_4',
    version: '20261120.101500-7ac8dd0a4',
    film: 'tt9000301',
    file: {
      id: 'a'.repeat(64),
      name: 'Cidade.de.Vidro.2012.1080p.WEB-DL.mkv',
      size: 2_147_483_648,
      container: 'mkv',
      codec: 'hevc',
      resolution: 1080,
      audio: ['pt-BR', 'en'],
      provider: 'torrentio',
      route: 'debrid',
      link: { readable: false, cache: 'answered' },
    },
    position: 754,
    audio: 'pt-BR',
    subtitle: 'off',
    device: {
      kind: 'desktop',
      network: 'unknown',
      browser: 'chrome',
      browserVersion: '143.0',
      engine: 'blink',
      system: 'linux',
    },
    steps: [
      {
        step: 'start',
        ago: 4210,
        duration: 1830,
        status: 200,
        reason: 'success',
        format: 'json',
      },
      { step: 'seek', ago: 900, reason: 'asked', position: 754 },
      { step: 'media', ago: 3, reason: 'error', format: 'none' },
    ],
  },
}

export default {
  title: 'Screens/Operacoes',
  component: Operations,
  ...onScreen('/operacoes'),
  args: {
    page: {
      push: {
        enabled: true,
        pending: 0,
        failures: 0,
        failingSince: null,
        lastError: null,
        alert: false,
        lastPushedAt: '2026-11-20T09:12:00Z',
        queued: [],
      },
      evaluation: EVALUATION,
      consult: null,
      replay: REPLAY,
      schema: [
        { name: 'filmes', kind: 'table', columns: ['id', 'titulo', 'ano'] },
        {
          name: 'notas_vigentes',
          kind: 'view',
          columns: ['pessoa', 'filme_id', 'nota'],
        },
      ],
      notifications: null,
    },
    readEvaluation: () => Promise.resolve(EVALUATION),
    readReplay: () => Promise.resolve(REPLAY),
    children: (
      <>
        <ModerationStatus />
        <FlagsQueue flags={[]} />
        <PlaybackSection
          households={[
            {
              household: 'casa-do-bruno',
              name: 'Casa do Bruno',
              members: 3,
              enabledOn: '2026-10-01',
            },
            {
              household: 'casa-da-lia',
              name: 'Casa da Lia',
              members: 2,
              enabledOn: null,
            },
          ]}
        />
        <FailureReportsSection reports={[FAILED]} />
      </>
    ),
  },
} satisfies Meta<typeof Operations>

export const Web: StoryObj<typeof Operations> = {}

/** `/operacoes/falhas/12`, one Relatório de falha. */
export const Falha: StoryObj<typeof Operations> = {
  render: () => <FailureReportScreen kept={FAILED} />,
}
