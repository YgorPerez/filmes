import type { Meta, StoryObj } from '@storybook/react-vite'
import type { EvaluationPanel, ReplayJob } from '#/platform/operations'
import { FlagsQueue, Operations } from '../operations'
import { PlaybackSection } from '../operations-playback'
import { ModerationStatus } from '../profile'
import { onScreen } from './screen.fixture'

// `/operacoes`, Operações, which only an admin opens: the push of
// filmes-dados up to date, the console with the schema, the evaluation and
// the replay idle, no Denúncia waiting, and the Casas the player may serve.

const EVALUATION: EvaluationPanel = {
  folder: 'ready',
  job: { state: 'idle' },
  report: null,
  previous: null,
}
const REPLAY: ReplayJob = { state: 'idle' }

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
      </>
    ),
  },
} satisfies Meta<typeof Operations>

export const Web: StoryObj<typeof Operations> = {}
