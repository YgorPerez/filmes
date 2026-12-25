import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Failure, KeptReport } from '@filmes/engine'
import { expect } from 'storybook/test'
import type { AddonStatus, PlaybackHousehold } from '#/content/operations-page'
import type { PlatformKeyStatuses } from '#/content/platform-keys'
import type { EvaluationPanel, ReplayJob } from '#/platform/operations'
import {
  FailureReportScreen,
  FailureScreen,
  FailuresSection,
} from '../failure-report-screen'
import { FlagsQueue, Operations } from '../operations'
import { AddonsSection } from '../operations-addons'
import { PlatformKeysSection } from '../operations-keys'
import { PlaybackSection } from '../operations-playback'
import { ModerationStatus } from '../profile'
import { onScreen } from './screen.fixture'

// `/operacoes`, Operações, which only an admin opens: the push of
// filmes-dados up to date, the console with the schema, the evaluation and
// the replay idle, no Denúncia waiting, no Chave do Finder yet, the Casas the
// player may serve and three Falhas; one of them and one of its reports have stories of their own.

const EVALUATION: EvaluationPanel = {
  folder: 'ready',
  job: { state: 'idle' },
  report: null,
  previous: null,
}
const REPLAY: ReplayJob = { state: 'idle' }
const FAILURE: Failure = {
  id: 3,
  client: 'site',
  operation: 'playback',
  code: 'media_error_4',
  engine: 'blink',
  state: 'new',
  fixedIn: null,
  lacking: [],
  count: 12,
  accounts: 3,
  vouched: true,
  firstVersion: '20261118.190210-5e88866f6',
  lastVersion: '20261120.101500-7ac8dd0a4',
  firstOn: '2026-11-18',
  lastOn: '2026-11-20',
}
const FAILURES: Failure[] = [
  FAILURE,
  {
    ...FAILURE,
    id: 1,
    code: 'media_stalled',
    engine: 'webkit',
    state: 'returned',
    fixedIn: '20261119.120000-0cad1bf2c',
    count: 5,
    accounts: 1,
  },
  {
    ...FAILURE,
    id: 2,
    code: 'no_source',
    state: 'not_repeated',
    lacking: ['device', 'network'],
    count: 1,
    accounts: 0,
    vouched: false,
    lastVersion: FAILURE.firstVersion,
  },
  {
    ...FAILURE,
    id: 4,
    operation: 'page',
    code: 'slow',
    route: '/filme/$id/',
    count: 7,
    accounts: 2,
  },
]

const FAILED: KeptReport & { image: string | null } = {
  image: null,
  id: 12,
  failure: 3,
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

const CASAS: PlaybackHousehold[] = [
  {
    household: 'casa-do-bruno',
    name: 'Casa do Bruno',
    members: 3,
    enabledOn: '2026-10-01',
    platformKeyOn: null,
    platformOpens: [],
  },
  {
    household: 'casa-da-lia',
    name: 'Casa da Lia',
    members: 2,
    enabledOn: null,
    platformKeyOn: null,
    platformOpens: [],
  },
]
const STATUSES: PlatformKeyStatuses = {
  'real-debrid': {
    state: 'active',
    detail: {
      service: 'real-debrid',
      account: 'finder',
      premiumUntil: '2027-01-15',
    },
  },
  torbox: { state: 'refused' },
  alldebrid: { state: 'unavailable' },
  premiumize: { state: 'unreadable' },
}

const ADDONS: AddonStatus[] = [
  { name: 'torrentio', state: 'healthy' },
  { name: 'comet', state: 'healthy' },
  { name: 'mico-leao-dublado', state: 'healthy' },
]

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
        <PlatformKeysSection
          keys={[]}
          loadedAt={0}
          readStatuses={() => Promise.resolve({})}
        />
        <AddonsSection addons={ADDONS} />
        <PlaybackSection households={CASAS} />
        <FailuresSection failures={FAILURES} />
      </>
    ),
  },
} satisfies Meta<typeof Operations>

/** What the server says of a request that broke (#2929). */
const SERVER: KeptReport = {
  id: 14,
  failure: 5,
  at: '2026-11-20T23:52:00Z',
  account: null,
  title: null,
  report: {
    client: 'server',
    operation: 'request',
    code: 'sqlite_error',
    reason: 'database_busy',
    request: '0f52f556-d2d4-4609-8e2f-dd56d2d4d609',
    version: '20261120.101500-7ac8dd0a4',
    stack: [
      {
        file: 'packages/engine/src/lists/lists.ts',
        line: 88,
        name: 'filmList',
      },
      { file: 'node_modules/effect/dist/internal/effect.js', line: 759 },
      { file: 'frontend/src/platform/engine.ts', line: 128, name: 'run' },
    ],
  },
}

export const Web: StoryObj<typeof Operations> = {}

/** The Chaves do Finder (#3448) in each state a service answers, and a Casa
 * authorized to use them. */
export const ChavesDoFinder: StoryObj<typeof Operations> = {
  args: {
    children: (
      <>
        <PlatformKeysSection
          keys={(
            ['real-debrid', 'torbox', 'alldebrid', 'premiumize'] as const
          ).map((service) => ({ service, configuredOn: '2026-11-20' }))}
          loadedAt={0}
          readStatuses={() => Promise.resolve(STATUSES)}
          notice="chave-salva"
        />
        <PlaybackSection
          households={[
            { ...CASAS[0]!, platformKeyOn: '2026-11-20' },
            ...CASAS.slice(1),
          ]}
          notice="autorizada"
        />
      </>
    ),
  },
}

/** What each Casa opened through the Chave do Finder (#3452), and its
 * Conferências do arquivo apart (#3456): one that uses it,
 * its days open, one just authorized, and one that uses it no more. */
export const AberturasPelaChave: StoryObj<typeof Operations> = {
  args: {
    children: (
      <PlaybackSection
        households={[
          {
            ...CASAS[0]!,
            platformKeyOn: '2026-10-02',
            platformOpens: [
              { day: '2026-11-20', opens: 4, checks: 9 },
              { day: '2026-11-19', opens: 1, checks: 0 },
              { day: '2026-11-15', opens: 0, checks: 1 },
              { day: '2026-11-14', opens: 128, checks: 30 },
            ],
          },
          {
            ...CASAS[0]!,
            household: 'abrigo',
            name: 'Abrigo',
            platformKeyOn: '2026-11-20',
          },
          {
            ...CASAS[1]!,
            platformOpens: [{ day: '2026-09-30', opens: 1, checks: 0 }],
          },
        ]}
      />
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByText(
        '133 aberturas e 40 conferências pela Chave do Finder em 90 dias',
      ),
    )
    await expect(canvas.getByText('14 nov 2026')).toBeVisible()
    await expect(canvas.getByText('1 conferência')).toBeVisible()
    await expect(
      canvas.getByText('128 aberturas · 30 conferências'),
    ).toBeVisible()
    await expect(
      canvas.getByText('Nenhuma abertura pela Chave do Finder em 90 dias'),
    ).toBeVisible()
    await expect(
      canvas.getByText('1 abertura pela Chave do Finder em 90 dias'),
    ).toBeVisible()
  },
}

/** The Stremio addons (#3606), all healthy. */
export const AddonsSaudaveis: StoryObj<typeof Operations> = {
  args: { children: <AddonsSection addons={ADDONS} /> },
}

/** One addon throttled the server and rests. */
export const AddonEmPausa: StoryObj<typeof Operations> = {
  args: {
    children: (
      <AddonsSection
        addons={[
          ADDONS[0]!,
          { name: 'comet', state: 'resting' },
          ...ADDONS.slice(2),
        ]}
      />
    ),
  },
}

/** No addon is on. */
export const SemAddons: StoryObj<typeof Operations> = {
  args: { children: <AddonsSection addons={[]} /> },
}

/** A key its service refused, and a Casa that stopped playing before it was
 * authorized. */
export const ChaveRecusada: StoryObj<typeof Operations> = {
  args: {
    children: (
      <>
        <PlatformKeysSection
          keys={[{ service: 'real-debrid', configuredOn: '2026-11-20' }]}
          loadedAt={0}
          readStatuses={() => Promise.resolve(STATUSES)}
          refusal="chave-recusada"
        />
        <PlaybackSection households={CASAS} refusal="sem-reproducao" />
      </>
    ),
  },
}

const SLOW: KeptReport = {
  id: 14,
  failure: 4,
  at: '2026-11-20T21:07:00Z',
  account: 'Bruno',
  title: { title: 'Cidade de Vidro', year: 2012 },
  report: {
    client: 'site',
    operation: 'page',
    code: 'slow',
    route: '/filme/$id/',
    took: 4210,
    version: '20261120.101500-7ac8dd0a4',
    film: 'tt9000301',
    device: { kind: 'desktop', browser: 'chrome', browserVersion: '143.0' },
  },
}

/** `/operacoes/falhas/3`, one Falha with a report of it. */
export const Falha: StoryObj<typeof Operations> = {
  render: () => <FailureScreen failure={{ ...FAILURE, reports: [FAILED] }} />,
}

/** A page slow to open (#3167): its route, and how long each one took. */
export const TelaLenta: StoryObj<typeof Operations> = {
  render: () => (
    <FailureScreen failure={{ ...FAILURES[3]!, reports: [SLOW] }} />
  ),
}

/** `/operacoes/relatorios/12`, one Relatório de falha. */
export const Relatorio: StoryObj<typeof Operations> = {
  render: () => <FailureReportScreen kept={FAILED} />,
}

/** `/operacoes/relatorios/14`, one of the server itself. */
export const Servidor: StoryObj<typeof Operations> = {
  render: () => <FailureReportScreen kept={{ ...SERVER, image: null }} />,
}
